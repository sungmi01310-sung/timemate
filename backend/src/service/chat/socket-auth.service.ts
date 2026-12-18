import { Injectable } from '@nestjs/common';
import { MemberStatus } from '@prisma/client';
import { JwtTokenService } from '../jwt/jwtToken.service.js';
import { RedisService } from '../redis/redis.service.js';
import { MemberRepository } from '../../repository/member/member.repository.js';
import { ACCESS_TOKEN_COOKIE } from '../../config/auth.constants.js';
import type { ChatErrorCode } from '../../type/chat.type.js';

export class SocketAuthError extends Error {
  constructor(
    readonly code: Extract<ChatErrorCode, 'UNAUTHENTICATED' | 'AUTH_EXPIRED'>,
    message: string,
  ) {
    super(message);
  }
}

/** Cookie 헤더에서 이름 하나만 꺼낸다 (cookie-parser 와 같은 디코딩) */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw.startsWith('"') ? raw.slice(1, -1) : raw);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 소켓 연결 인증 — HTTP 의 JwtStrategy 와 같은 검사를 한다.
 *
 * - 토큰은 handshake 의 HttpOnly 쿠키(accessToken)에서만 읽는다.
 *   URL Query String 이나 handshake.auth 로 받은 토큰은 쓰지 않는다 (로그·히스토리 노출 방지).
 * - 서명·만료·issuer → 로그아웃(블랙리스트) → 회원 상태(ACTIVE) 순서로 확인
 */
@Injectable()
export class SocketAuthService {
  constructor(
    private readonly jwtTokenService: JwtTokenService,
    private readonly redisService: RedisService,
    private readonly memberRepository: MemberRepository,
  ) {}

  async authenticate(cookieHeader: string | undefined) {
    const token = readCookie(cookieHeader, ACCESS_TOKEN_COOKIE);
    if (!token) throw new SocketAuthError('UNAUTHENTICATED', '로그인이 필요합니다.');

    let claims;
    try {
      claims = await this.jwtTokenService.verifyAccessToken(token);
    } catch {
      // 만료와 위조를 구분하지 않고, 클라이언트는 refresh 후 한 번만 재시도한다
      throw new SocketAuthError('AUTH_EXPIRED', '로그인이 만료되었습니다.');
    }
    if (!claims.jti || typeof claims.id !== 'number' || !claims.exp) {
      throw new SocketAuthError('UNAUTHENTICATED', '유효하지 않은 토큰입니다.');
    }
    if (await this.redisService.isBlacklisted(claims.jti)) {
      throw new SocketAuthError('UNAUTHENTICATED', '로그아웃된 토큰입니다.');
    }
    const member = await this.memberRepository.findStatusById(claims.id);
    if (!member || member.memberStatus !== MemberStatus.ACTIVE) {
      throw new SocketAuthError('UNAUTHENTICATED', '사용할 수 없는 계정입니다.');
    }
    return { memberId: member.id, jti: claims.jti, exp: claims.exp };
  }
}
