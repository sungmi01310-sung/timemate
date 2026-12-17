import type { Request } from 'express';
import type { MemberRole } from '@prisma/client';

/** LocalStrategy 가 검증 후 req.user 에 담는 최소 정보 (학원 JwtPayload 구조 유지) */
export interface JwtPayload {
  id: number;
  memberEmail: string;
  memberProvider: string;
  memberRole: MemberRole;
}

/** Access Token 클레임 — 비밀번호·개인정보는 넣지 않는다 */
export interface AccessTokenClaims {
  id: number;
  email: string;
  provider: string;
  role: MemberRole;
  jti: string; // 토큰 고유 ID (로그아웃 시 블랙리스트 키)
  iat?: number;
  exp?: number;
}

/** Refresh Token 클레임 */
export interface RefreshTokenClaims {
  id: number;
  email: string;
  provider: string;
  role: MemberRole;
  sid: string; // 세션 ID (기기/브라우저 단위)
  remember: boolean; // 로그인 상태 유지 여부
  jti: string;
  iat?: number;
  exp?: number;
}

/** JwtStrategy 검증 후 req.user */
export interface AuthMember {
  id: number;
  memberEmail: string;
  memberRole: MemberRole;
  jti: string;
  exp: number;
}

export interface LocalAuthRequest extends Request {
  user: JwtPayload;
}

export interface AuthRequest extends Request {
  user: AuthMember;
}
