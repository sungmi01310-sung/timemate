import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { RedisService } from '../redis/redis.service.js';
import { parseDurationToSeconds, sha256 } from '../../common/util/token.util.js';
import type { AccessTokenClaims, JwtPayload, RefreshTokenClaims } from '../../type/auth.type.js';

export interface IssuedRefreshToken {
  refreshToken: string;
  sessionId: string;
  /** 초 단위 남은 수명 (Redis TTL · 쿠키 maxAge) */
  ttl: number;
}

/**
 * JWT 발급·검증 (학원 JwtTokenService 확장)
 *
 * 학원 코드와 달라진 점
 * 1. Access / Refresh Secret 분리, 만료시간은 .env 로 관리
 * 2. Refresh Token 은 Redis 에 원문이 아닌 SHA-256 해시로 저장 (refresh:{id}:{sessionId})
 * 3. 재발급 시 Refresh Token 도 새로 발급(Rotation) → 이전 토큰을 다시 쓰면 세션 폐기(재사용 감지)
 * 4. Access Token 에 jti 를 넣어 로그아웃 시 블랙리스트 등록
 */
@Injectable()
export class JwtTokenService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly issuer: string;
  readonly accessTtl: number;
  private readonly refreshTtl: number;
  private readonly refreshShortTtl: number;

  constructor(
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    config: ConfigService,
  ) {
    this.accessSecret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
    this.refreshSecret = config.getOrThrow<string>('JWT_REFRESH_SECRET');
    if (this.accessSecret === this.refreshSecret) {
      throw new Error('JWT_ACCESS_SECRET 과 JWT_REFRESH_SECRET 은 서로 달라야 합니다.');
    }
    this.issuer = config.get<string>('JWT_ISSUER', 'timemate');
    this.accessTtl = parseDurationToSeconds(config.get<string>('JWT_ACCESS_EXPIRES_IN', '15m'));
    this.refreshTtl = parseDurationToSeconds(config.get<string>('JWT_REFRESH_EXPIRES_IN', '7d'));
    this.refreshShortTtl = parseDurationToSeconds(config.get<string>('JWT_REFRESH_SHORT_EXPIRES_IN', '1d'));
  }

  /** Access Token 발급 (짧은 수명, 최소 정보만) */
  async generateAccessToken(payload: JwtPayload): Promise<string> {
    return this.jwtService.signAsync(
      // iatMs: 밀리초 발급 시각 — 비밀번호 변경 등으로 "이 시각 이전 토큰 무효" 처리할 때 같은 초에 발급된 토큰도 구분 (STEP 10)
      { id: payload.id, email: payload.memberEmail, provider: payload.memberProvider, role: payload.memberRole, iatMs: Date.now() },
      { secret: this.accessSecret, issuer: this.issuer, expiresIn: this.accessTtl, jwtid: randomUUID() },
    );
  }

  /**
   * Refresh Token 발급 + Redis 세션 저장
   * @param remember 로그인 상태 유지 여부 (O: 7d, X: 1d)
   * @param sessionId Rotation 시 기존 세션 ID 유지
   */
  async generateRefreshToken(payload: JwtPayload, remember: boolean, sessionId: string = randomUUID()): Promise<IssuedRefreshToken> {
    const ttl = remember ? this.refreshTtl : this.refreshShortTtl;
    const refreshToken = await this.jwtService.signAsync(
      {
        id: payload.id,
        email: payload.memberEmail,
        provider: payload.memberProvider,
        role: payload.memberRole,
        sid: sessionId,
        remember,
      },
      { secret: this.refreshSecret, issuer: this.issuer, expiresIn: ttl, jwtid: randomUUID() },
    );
    await this.redisService.setRefreshSession(payload.id, sessionId, sha256(refreshToken), ttl);
    return { refreshToken, sessionId, ttl };
  }

  /** Access Token 서명·만료 검증 */
  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    try {
      return await this.jwtService.verifyAsync<AccessTokenClaims>(token, { secret: this.accessSecret, issuer: this.issuer });
    } catch {
      throw new UnauthorizedException('유효하지 않은 토큰입니다.');
    }
  }

  /** Refresh Token 서명·만료 검증 (Redis 확인 전 단계) */
  async verifyRefreshToken(token: string): Promise<RefreshTokenClaims> {
    try {
      return await this.jwtService.verifyAsync<RefreshTokenClaims>(token, { secret: this.refreshSecret, issuer: this.issuer });
    } catch {
      throw new UnauthorizedException('로그인이 만료되었습니다. 다시 로그인해 주세요.');
    }
  }

  /**
   * Refresh Token Rotation
   * 1) 서명·만료 확인  2) Redis 에 저장된 해시와 비교
   * 3) 일치 → 같은 세션 ID 로 새 Refresh Token 발급(이전 토큰은 즉시 무효)
   *    불일치 → 이미 사용된(탈취 의심) 토큰이므로 세션 자체를 폐기
   */
  async rotateRefreshToken(oldToken: string): Promise<{ claims: RefreshTokenClaims; issued: IssuedRefreshToken }> {
    const claims = await this.verifyRefreshToken(oldToken);
    const storedHash = await this.redisService.getRefreshSession(claims.id, claims.sid);
    if (!storedHash) {
      throw new UnauthorizedException('로그인이 만료되었습니다. 다시 로그인해 주세요.');
    }
    if (storedHash !== sha256(oldToken)) {
      await this.redisService.deleteRefreshSession(claims.id, claims.sid);
      throw new UnauthorizedException('보안을 위해 로그아웃되었습니다. 다시 로그인해 주세요.');
    }
    const issued = await this.generateRefreshToken(this.toPayload(claims), claims.remember, claims.sid);
    return { claims, issued };
  }

  /** 로그아웃: Refresh 세션 삭제 (토큰이 위조·만료여도 오류 없이 종료) */
  async revokeRefreshToken(token: string | undefined) {
    if (!token) return false;
    let claims: RefreshTokenClaims;
    try {
      claims = await this.jwtService.verifyAsync<RefreshTokenClaims>(token, {
        secret: this.refreshSecret,
        issuer: this.issuer,
        ignoreExpiration: true,
      });
    } catch {
      return false; // 위조된 토큰
    }
    // Redis 장애(503)는 그대로 전달
    await this.redisService.deleteRefreshSession(claims.id, claims.sid);
    return true;
  }

  /** 로그아웃: Access Token 을 남은 만료시간 동안 블랙리스트에 등록. 등록한 토큰의 클레임을 반환 */
  async blacklistAccessToken(token: string | undefined): Promise<AccessTokenClaims | null> {
    if (!token) return null;
    let claims: AccessTokenClaims;
    try {
      claims = await this.verifyAccessToken(token);
    } catch {
      return null; // 이미 만료·위조된 토큰은 등록할 필요 없음
    }
    await this.redisService.addToBlacklist(claims.jti, this.getRemainingSeconds(claims.exp));
    return claims;
  }

  /** 토큰 남은 시간(초) — 학원 getTokenExpiresIn 과 같은 계산 */
  getRemainingSeconds(exp: number | undefined) {
    if (!exp) return 0;
    return Math.max(0, exp - Math.floor(Date.now() / 1000));
  }

  private toPayload(claims: RefreshTokenClaims): JwtPayload {
    return { id: claims.id, memberEmail: claims.email, memberProvider: claims.provider, memberRole: claims.role };
  }
}
