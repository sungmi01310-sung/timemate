import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { MemberStatus } from '@prisma/client';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { RedisService } from '../../../service/redis/redis.service.js';
import { MemberRepository } from '../../../repository/member/member.repository.js';
import { ACCESS_TOKEN_COOKIE } from '../../../config/auth.constants.js';
import { issuedAtMs, type AccessTokenClaims, type AuthMember } from '../../../type/auth.type.js';

/** 1순위: HttpOnly 쿠키, 2순위: Authorization: Bearer (Swagger·API 테스트용) */
const fromCookie = (req: Request): string | null => {
  const cookies = req.cookies as Record<string, string> | undefined;
  return cookies?.[ACCESS_TOKEN_COOKIE] ?? null;
};

/**
 * JWT 전략 (학원 코드에는 없던 부분 — /auth/me 에서 쿠키를 직접 파싱하던 것을 Guard 로 일반화)
 * passport-jwt 가 서명·만료·issuer 를 검증한 뒤 validate() 를 호출한다.
 * validate 에서 추가로 확인: 로그아웃(블랙리스트) 여부, 회원 상태
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly redisService: RedisService,
    private readonly memberRepository: MemberRepository,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([fromCookie, ExtractJwt.fromAuthHeaderAsBearerToken()]),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      issuer: config.get<string>('JWT_ISSUER', 'timemate'),
    });
  }

  async validate(claims: AccessTokenClaims): Promise<AuthMember> {
    if (!claims.jti || typeof claims.id !== 'number') throw new UnauthorizedException('유효하지 않은 토큰입니다.');

    // Redis 장애 시 503 이 던져진다 → 검증을 건너뛰지 않음
    if (await this.redisService.isBlacklisted(claims.jti)) {
      throw new UnauthorizedException('로그아웃된 토큰입니다.');
    }
    // 비밀번호 변경·다른 기기 로그아웃·탈퇴 이전에 발급된 토큰 거부 (STEP 10)
    const revokedBefore = await this.redisService.getTokensRevokedBefore(claims.id);
    if (revokedBefore !== null && issuedAtMs(claims) < revokedBefore) {
      throw new UnauthorizedException('보안을 위해 다시 로그인해 주세요.');
    }

    const member = await this.memberRepository.findStatusById(claims.id);
    if (!member || member.memberStatus !== MemberStatus.ACTIVE) {
      throw new UnauthorizedException('사용할 수 없는 계정입니다.');
    }

    return { id: member.id, memberEmail: member.memberEmail, memberRole: member.memberRole, jti: claims.jti, exp: claims.exp ?? 0, provider: claims.provider };
  }
}
