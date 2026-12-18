import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MemberStatus } from '@prisma/client';
import bcrypt from 'bcrypt';
import { JwtTokenService } from '../jwt/jwtToken.service.js';
import { MemberService } from '../member/member.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SessionEvents } from './session.events.js';
import { MemberRepository } from '../../repository/member/member.repository.js';
import type { RegisterDTO, ResetPasswordDTO } from '../../domain/dto/auth.dto.js';
import type { MemberResponse } from '../../domain/response/member.response.js';
import type { JwtPayload } from '../../type/auth.type.js';
import { INVALID_CREDENTIALS_MESSAGE, TERMS_VERSION } from '../../config/auth.constants.js';
import { generateSecureToken, sha256 } from '../../common/util/token.util.js';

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
  private readonly webOrigin: string;
  private readonly isProduction: boolean;

  constructor(
    private readonly jwtTokenService: JwtTokenService,
    private readonly memberRepository: MemberRepository,
    private readonly memberService: MemberService,
    private readonly redisService: RedisService,
    config: ConfigService,
    private readonly sessionEvents: SessionEvents,
  ) {
    this.maxLoginAttempts = Number(config.get('LOGIN_MAX_ATTEMPTS', 5));
    this.loginLockSeconds = Number(config.get('LOGIN_LOCK_SECONDS', 900));
    this.resetTtl = Number(config.get('PASSWORD_RESET_TTL', 1800));
    this.webOrigin = config.get<string>('WEB_ORIGIN', 'http://localhost:3100').split(',')[0].trim();
    this.isProduction = config.get<string>('NODE_ENV') === 'production';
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
    return this.memberService.createLocalMember({
      memberEmail: dto.memberEmail,
      memberName: dto.memberName,
      memberNickname: dto.memberNickname,
      memberIntroduction: dto.memberIntroduction,
      hashedPassword,
      termsVersion: TERMS_VERSION,
      marketingAgreed: dto.agreeMarketing === true,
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
   * ⚠️ 이메일 발송 서비스 미도입: 개발 환경에서만 서버 콘솔에 링크를 출력한다.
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

    if (!this.isProduction) {
      // 개발 환경 전용 — 운영에서는 절대 출력하지 않는다 (이메일 발송으로 대체 예정)
      this.logger.warn(`[DEV ONLY] 비밀번호 재설정 링크 (${Math.round(this.resetTtl / 60)}분 유효): ${this.webOrigin}/reset-password?token=${token}`);
    }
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
    await this.redisService.deleteAllRefreshSessions(memberId);
  }

  private async assertRate(key: string, limit: number, windowSeconds: number) {
    const count = await this.redisService.increment(key, windowSeconds);
    if (count > limit) {
      throw new HttpException('요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
