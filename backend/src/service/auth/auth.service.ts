import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MemberStatus } from '@prisma/client';
import bcrypt from 'bcrypt';
import { JwtTokenService } from '../jwt/jwtToken.service.js';
import { MemberService } from '../member/member.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SessionEvents } from './session.events.js';
import { MemberRepository } from '../../repository/member/member.repository.js';
import type { ChangePasswordDTO, RegisterDTO, ResetPasswordDTO } from '../../domain/dto/auth.dto.js';
import type { MemberResponse } from '../../domain/response/member.response.js';
import type { AuthMember, JwtPayload, RefreshTokenClaims } from '../../type/auth.type.js';
import { INVALID_CREDENTIALS_MESSAGE, TERMS_VERSION } from '../../config/auth.constants.js';
import { generateSecureToken, sha256 } from '../../common/util/token.util.js';
import { NotificationTriggers } from '../notification/notification-triggers.service.js';
import { MailService } from '../mail/mail.service.js';
import { MailTemplates } from '../mail/mail-templates.js';
import { EMAIL_VERIFY } from '../../config/auth.constants.js';

/** 현재 기기의 Refresh 세션은 그대로 두고 Access Token 만 새로 발급한 결과 (STEP 10) */
export interface AccessOnlyToken {
  accessToken: string;
  accessTtl: number;
}

export interface LoginTokens {
  accessToken: string;
  refreshToken: string;
  accessTtl: number;
  refreshTtl: number;
  remember: boolean;
}

/**
 * 인증 비즈니스 로직 (학원 AuthService 확장)
 * 회원가입 · 로그인 검증 · 비밀번호 해시 · 토큰 발급/재발급/폐기 · 비밀번호 재설정
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly saltRound = 10;
  /** 존재하지 않는 계정도 bcrypt 비교를 수행해 응답 시간으로 계정 존재 여부를 추측하지 못하게 한다 */
  private readonly dummyHash = bcrypt.hashSync('timemate-dummy-password', 10);
  private readonly maxLoginAttempts: number;
  private readonly loginLockSeconds: number;
  private readonly resetTtl: number;
  private readonly emailVerifyTtl: number;
  private readonly webOrigin: string;

  constructor(
    private readonly jwtTokenService: JwtTokenService,
    private readonly memberRepository: MemberRepository,
    private readonly memberService: MemberService,
    private readonly redisService: RedisService,
    config: ConfigService,
    private readonly sessionEvents: SessionEvents,
    private readonly notificationTriggers: NotificationTriggers,
    private readonly mail: MailService,
  ) {
    this.maxLoginAttempts = Number(config.get('LOGIN_MAX_ATTEMPTS', 5));
    this.loginLockSeconds = Number(config.get('LOGIN_LOCK_SECONDS', 900));
    this.resetTtl = Number(config.get('PASSWORD_RESET_TTL', 1800));
    this.emailVerifyTtl = Number(config.get('EMAIL_TOKEN_EXPIRES_IN', EMAIL_VERIFY.ttlSeconds));
    this.webOrigin = config.get<string>('WEB_ORIGIN', 'http://localhost:3100').split(',')[0].trim();
  }

  /* ── 비밀번호 (학원 코드 재사용) ─────────────────────── */

  async hashPassword(password: string) {
    return bcrypt.hash(password, this.saltRound);
  }

  async comparePassword(password: string, hashPassword: string) {
    return bcrypt.compare(password, hashPassword);
  }

  /* ── 회원가입 ────────────────────────────────────────── */

  async register(dto: RegisterDTO): Promise<MemberResponse> {
    if (dto.memberPassword !== dto.memberPasswordConfirm) {
      throw new BadRequestException('비밀번호가 일치하지 않습니다.');
    }
    const hashedPassword = await this.hashPassword(dto.memberPassword);
    const created = await this.memberService.createLocalMember({
      memberEmail: dto.memberEmail,
      memberName: dto.memberName,
      memberNickname: dto.memberNickname,
      memberIntroduction: dto.memberIntroduction,
      hashedPassword,
      termsVersion: TERMS_VERSION,
      marketingAgreed: dto.agreeMarketing === true,
    });
    // STEP 16 — 가입은 이미 끝났다. 인증 메일 준비·발송이 실패해도 가입을 되돌리지 않는다 (마이페이지에서 재발송)
    if (created.memberEmail) {
      await this.issueEmailVerification(created.id, created.memberEmail, created.memberNickname).catch((e: unknown) =>
        this.logger.warn(`가입 인증 메일 준비 실패 member=${created.id}: ${(e as Error).message}`),
      );
    }
    return created;
  }

  /* ── 이메일 인증 (STEP 16) ───────────────────────────── */

  /**
   * 인증 메일 재발송 — 로그인한 본인만. 60초에 1번, 1시간에 5번까지.
   * 새로 발급하면 이전 링크는 즉시 무효가 된다.
   */
  async requestEmailVerification(member: AuthMember): Promise<{ alreadyVerified: boolean; cooldownSeconds: number }> {
    const m = await this.memberRepository.findEmailVerification(member.id);
    if (!m?.memberEmail) throw new BadRequestException('계정에 이메일 주소가 없어 인증할 수 없어요.');
    if (m.emailVerifiedAt) return { alreadyVerified: true, cooldownSeconds: 0 };
    if ((await this.redisService.increment(`email-verify-cooldown:${member.id}`, EMAIL_VERIFY.resendCooldownSeconds)) > 1) {
      throw new HttpException('인증 메일을 방금 보냈어요. 잠시 후 다시 요청해 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if ((await this.redisService.increment(`email-verify-hourly:${member.id}`, 3600)) > EMAIL_VERIFY.maxPerHour) {
      throw new HttpException('인증 메일 요청이 너무 많아요. 1시간 뒤 다시 시도해 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }
    await this.issueEmailVerification(member.id, m.memberEmail, m.memberNickname);
    return { alreadyVerified: false, cooldownSeconds: EMAIL_VERIFY.resendCooldownSeconds };
  }

  /** 링크 확인 — 토큰은 한 번만 쓸 수 있고(GETDEL), 발급 후 이메일이 바뀌었으면 인증하지 않는다 */
  async confirmEmailVerification(token: string, ip: string) {
    await this.assertRate(`email-verify-confirm:${ip}`, 30, 900);
    const saved = await this.redisService.takeJson<{ memberId: number; email: string }>(`email-verify:${sha256(token)}`);
    if (!saved) throw new BadRequestException('링크가 만료되었거나 이미 사용되었어요. 인증 메일을 다시 요청해 주세요.');
    await this.redisService.deleteKey(`email-verify-member:${saved.memberId}`);
    const m = await this.memberRepository.findEmailVerification(saved.memberId);
    if (!m || m.memberStatus !== MemberStatus.ACTIVE || m.memberEmail !== saved.email) {
      throw new BadRequestException('링크가 만료되었거나 이미 사용되었어요. 인증 메일을 다시 요청해 주세요.');
    }
    if (!m.emailVerifiedAt) await this.memberRepository.markEmailVerified(saved.memberId);
    return { verified: true };
  }

  /** 토큰 발급(원문은 메일 링크에만, Redis 에는 SHA-256 해시) → 이전 토큰 무효화 → 메일은 백그라운드로 */
  private async issueEmailVerification(memberId: number, email: string, nickname: string) {
    const token = generateSecureToken();
    const hash = sha256(token);
    const previous = await this.redisService.getJson<string>(`email-verify-member:${memberId}`);
    if (previous) await this.redisService.deleteKey(`email-verify:${previous}`);
    await this.redisService.setJson(`email-verify:${hash}`, { memberId, email }, this.emailVerifyTtl);
    await this.redisService.setJson(`email-verify-member:${memberId}`, hash, this.emailVerifyTtl);
    const minutes = Math.round(this.emailVerifyTtl / 60);
    this.mail.sendInBackground({
      to: email,
      template: 'EMAIL_VERIFICATION',
      ...MailTemplates.emailVerification({ nickname, link: `${this.webOrigin}/verify-email?token=${token}`, minutes }),
    });
  }

  /* ── 로그인 ──────────────────────────────────────────── */

  private loginRateKey = (email: string, ip: string) => `login-fail:${email}:${ip}`;

  /**
   * LocalStrategy 에서 호출 — 이메일/비밀번호 검증
   * - 계정 없음 / 비밀번호 불일치 / 비활성 계정 모두 같은 메시지 (계정 존재 여부 비노출)
   * - 같은 이메일+IP 로 연속 실패 시 일정 시간 차단 (Redis 카운터)
   */
  async validateMember(rawEmail: string, password: string, ip: string): Promise<JwtPayload> {
    const memberEmail = (rawEmail ?? '').trim().toLowerCase();
    if (!memberEmail || !password || memberEmail.length > 191 || password.length > 64) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const rateKey = this.loginRateKey(memberEmail, ip);
    const failures = await this.redisService.getCount(rateKey);
    if (failures >= this.maxLoginAttempts) {
      const ttl = await this.redisService.getTtl(rateKey);
      const minutes = Math.max(1, Math.ceil(ttl / 60));
      throw new HttpException(`로그인 시도가 너무 많습니다. ${minutes}분 후 다시 시도해 주세요.`, HttpStatus.TOO_MANY_REQUESTS);
    }

    const member = await this.memberRepository.findLocalAccountByEmail(memberEmail);
    const hash = member?.socials[0]?.memberPassword ?? this.dummyHash;
    const isMatch = await this.comparePassword(password, hash);

    if (!member || !member.socials[0]?.memberPassword || !isMatch || member.memberStatus !== MemberStatus.ACTIVE) {
      await this.redisService.increment(rateKey, this.loginLockSeconds);
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    await this.redisService.resetCount(rateKey);
    return { id: member.id, memberEmail: member.memberEmail, memberProvider: 'LOCAL', memberRole: member.memberRole };
  }

  /** 로그인 성공 → Access / Refresh 발급 */
  async login(payload: JwtPayload, remember: boolean): Promise<LoginTokens> {
    const accessToken = await this.jwtTokenService.generateAccessToken(payload);
    const { refreshToken, ttl } = await this.jwtTokenService.generateRefreshToken(payload, remember);
    return { accessToken, refreshToken, accessTtl: this.jwtTokenService.accessTtl, refreshTtl: ttl, remember };
  }

  /** Refresh Token 으로 Access 재발급 + Refresh Rotation */
  async refresh(refreshToken: string): Promise<LoginTokens> {
    const { claims, issued } = await this.jwtTokenService.rotateRefreshToken(refreshToken);

    // 정지·탈퇴된 회원은 재발급 불가
    const member = await this.memberRepository.findStatusById(claims.id);
    if (!member || member.memberStatus !== MemberStatus.ACTIVE) {
      await this.redisService.deleteRefreshSession(claims.id, claims.sid);
      throw new UnauthorizedException('로그인이 만료되었습니다. 다시 로그인해 주세요.');
    }

    const accessToken = await this.jwtTokenService.generateAccessToken({
      id: member.id,
      memberEmail: member.memberEmail,
      memberProvider: claims.provider,
      memberRole: member.memberRole,
    });
    return {
      accessToken,
      refreshToken: issued.refreshToken,
      accessTtl: this.jwtTokenService.accessTtl,
      refreshTtl: issued.ttl,
      remember: claims.remember,
    };
  }

  /** 로그아웃 — Refresh 세션 삭제 + Access 블랙리스트 */
  async logout(accessToken: string | undefined, refreshToken: string | undefined) {
    await this.jwtTokenService.revokeRefreshToken(refreshToken);
    const claims = await this.jwtTokenService.blacklistAccessToken(accessToken);
    // 이 토큰으로 연결된 채팅 소켓 끊기 (STEP 7)
    if (claims) this.sessionEvents.emitLogout({ memberId: claims.id, jti: claims.jti });
  }

  async me(memberId: number) {
    return this.memberService.getMe(memberId);
  }

  /* ── 가입 단계 중복 확인 (IP 당 요청 제한) ─────────────── */

  async checkEmail(memberEmail: string, ip: string) {
    await this.assertRate(`check:${ip}`, 30, 60);
    return this.memberService.isEmailAvailable(memberEmail);
  }

  async checkNickname(memberNickname: string, ip: string) {
    await this.assertRate(`check:${ip}`, 30, 60);
    return this.memberService.isNicknameAvailable(memberNickname);
  }

  /* ── 비밀번호 재설정 ─────────────────────────────────── */

  /**
   * 재설정 요청 — 계정 존재 여부와 관계없이 항상 같은 응답
   * STEP 16: 메일 발송 (응답을 기다리지 않음 → 응답 시간으로도 가입 여부를 알 수 없음). 링크·토큰은 로그에 남기지 않는다.
   */
  async forgotPassword(memberEmail: string, ip: string) {
    await this.assertRate(`forgot:${ip}`, 10, 900);
    // 같은 이메일로 반복 요청 시에도 응답은 동일하게 유지 (토큰만 발급하지 않음)
    const perEmail = await this.redisService.increment(`forgot-email:${memberEmail}`, 900);
    if (perEmail > 3) return;

    const member = await this.memberRepository.findIdAndStatusByEmail(memberEmail);
    if (!member || member.memberStatus !== MemberStatus.ACTIVE) return;

    const token = generateSecureToken();
    await this.redisService.setPasswordResetToken(sha256(token), member.id, this.resetTtl);

    this.mail.sendInBackground({
      to: memberEmail,
      template: 'PASSWORD_RESET',
      ...MailTemplates.passwordReset({ link: `${this.webOrigin}/reset-password?token=${token}`, minutes: Math.round(this.resetTtl / 60) }),
    });
  }

  /** 재설정 화면 진입 시 링크 유효성만 확인 (토큰을 소모하지 않음) */
  async verifyResetToken(token: string) {
    return (await this.redisService.peekPasswordResetToken(sha256(token))) !== null;
  }

  /** 새 비밀번호 저장 — 토큰은 1회만 사용 가능, 성공 시 모든 기기 로그아웃 */
  async resetPassword(dto: ResetPasswordDTO) {
    if (dto.newPassword !== dto.newPasswordConfirm) {
      throw new BadRequestException('비밀번호가 일치하지 않습니다.');
    }
    const memberId = await this.redisService.consumePasswordResetToken(sha256(dto.token));
    if (!memberId) {
      throw new BadRequestException('링크가 만료되었거나 이미 사용되었습니다. 비밀번호 찾기를 다시 진행해 주세요.');
    }
    const hashed = await this.hashPassword(dto.newPassword);
    await this.memberRepository.updateLocalPassword(memberId, hashed);
    // 모든 기기 로그아웃: Refresh 세션 삭제 + 이미 발급된 Access Token 무효 + 연결된 소켓 종료 (STEP 16 — Access 무효화 추가)
    await this.redisService.deleteAllRefreshSessions(memberId);
    await this.revokeIssuedTokens(memberId, 'PASSWORD_CHANGED');
    this.notificationTriggers.securityAlert(memberId, 'PASSWORD_CHANGED');
  }

  /* ── 계정 보안 (STEP 10) ─────────────────────────────── */

  /**
   * 로그인한 상태에서 비밀번호 변경
   * 1) 현재 비밀번호 확인 (실패 15분 5회 제한)  2) 새 비밀번호 해시 저장
   * 3) 지금 기기를 뺀 Refresh 세션 삭제 + 이 시각 이전 Access Token 전부 무효 + 소켓 끊기
   * 4) 지금 기기에는 새 Access Token 만 발급한다 (Refresh 는 교체하지 않음)
   *    — 끊긴 소켓이 응답보다 먼저 refresh 를 시도해도 기존 Refresh 로 성공하도록 (교체하면 재사용 감지로 로그아웃됨)
   *    현재 기기의 Refresh 세션을 확인할 수 없으면 모든 세션을 지우고 새로 로그인시킨다.
   */
  async changePassword(member: AuthMember, dto: ChangePasswordDTO, refreshToken: string | undefined): Promise<LoginTokens | AccessOnlyToken> {
    if (dto.newPassword !== dto.newPasswordConfirm) throw new BadRequestException('새 비밀번호가 일치하지 않습니다.');
    const hash = await this.memberRepository.findLocalPasswordById(member.id);
    if (!hash) throw new BadRequestException('소셜 로그인 계정은 비밀번호를 변경할 수 없어요.');
    await this.assertPassword(member.id, dto.currentPassword, hash, '현재 비밀번호가 올바르지 않습니다.');
    if (await this.comparePassword(dto.newPassword, hash)) throw new BadRequestException('현재 비밀번호와 다른 비밀번호를 입력해 주세요.');

    await this.memberRepository.updateLocalPassword(member.id, await this.hashPassword(dto.newPassword));
    const current = await this.currentSession(member.id, refreshToken);
    if (current) {
      await this.redisService.deleteOtherRefreshSessions(member.id, current.sid);
      await this.revokeIssuedTokens(member.id, 'PASSWORD_CHANGED');
      this.notificationTriggers.securityAlert(member.id, 'PASSWORD_CHANGED');
      return this.accessOnly(member.id);
    }
    await this.redisService.deleteAllRefreshSessions(member.id);
    await this.revokeIssuedTokens(member.id, 'PASSWORD_CHANGED');
    this.notificationTriggers.securityAlert(member.id, 'PASSWORD_CHANGED');
    return this.login(await this.payloadOf(member.id), false);
  }

  /** 현재 기기만 남기고 다른 기기 모두 로그아웃 — 현재 Refresh 세션은 유지, 새 Access 만 발급 (이유는 changePassword 참고) */
  async logoutOtherDevices(member: AuthMember, refreshToken: string | undefined): Promise<AccessOnlyToken> {
    const current = await this.currentSession(member.id, refreshToken);
    if (!current) throw new UnauthorizedException('로그인이 만료되었습니다. 다시 로그인해 주세요.');
    await this.redisService.deleteOtherRefreshSessions(member.id, current.sid);
    await this.revokeIssuedTokens(member.id, 'OTHER_DEVICES');
    this.notificationTriggers.securityAlert(member.id, 'OTHER_DEVICES_SIGNED_OUT');
    return this.accessOnly(member.id);
  }

  /** 요청한 기기의 Refresh 세션 — 서명·회원·Redis 저장 해시까지 맞아야 인정 */
  private async currentSession(memberId: number, refreshToken: string | undefined) {
    const claims = await this.refreshClaims(refreshToken);
    if (!claims || claims.id !== memberId) return null;
    const stored = await this.redisService.getRefreshSession(memberId, claims.sid);
    return stored && stored === sha256(refreshToken!) ? claims : null;
  }

  /** revokeIssuedTokens 이후에 호출해야 새 토큰의 발급 시각이 무효 기준보다 늦다 */
  private async accessOnly(memberId: number): Promise<AccessOnlyToken> {
    return { accessToken: await this.jwtTokenService.generateAccessToken(await this.payloadOf(memberId)), accessTtl: this.jwtTokenService.accessTtl };
  }

  /** 이 시각 이전에 발급된 Access Token 거부 + 그 회원의 소켓 끊기 (탈퇴에서도 사용) */
  async revokeIssuedTokens(memberId: number, reason: 'PASSWORD_CHANGED' | 'OTHER_DEVICES' | 'WITHDRAWN') {
    await this.redisService.revokeTokensIssuedBefore(memberId, Date.now(), this.jwtTokenService.accessTtl);
    this.sessionEvents.emitRevokeAll({ memberId, reason });
  }

  /** 본인 확인용 비밀번호 비교 — 실패 횟수 제한 (비밀번호 변경·탈퇴 공용) */
  async assertPassword(memberId: number, password: string, hash: string, message: string) {
    const key = `pw-confirm:${memberId}`;
    if ((await this.redisService.getCount(key)) >= this.maxLoginAttempts) {
      throw new HttpException('비밀번호 확인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!(await this.comparePassword(password ?? '', hash))) {
      await this.redisService.increment(key, this.loginLockSeconds);
      throw new BadRequestException(message);
    }
    await this.redisService.resetCount(key);
  }

  private async refreshClaims(token: string | undefined): Promise<RefreshTokenClaims | null> {
    if (!token) return null;
    try {
      return await this.jwtTokenService.verifyRefreshToken(token);
    } catch {
      return null;
    }
  }

  private async payloadOf(memberId: number): Promise<JwtPayload> {
    const m = await this.memberRepository.findStatusById(memberId);
    if (!m || m.memberStatus !== MemberStatus.ACTIVE) throw new UnauthorizedException('사용할 수 없는 계정입니다.');
    return { id: m.id, memberEmail: m.memberEmail, memberProvider: 'LOCAL', memberRole: m.memberRole };
  }

  private async assertRate(key: string, limit: number, windowSeconds: number) {
    const count = await this.redisService.increment(key, windowSeconds);
    if (count > limit) {
      throw new HttpException('요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
