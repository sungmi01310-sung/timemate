import type { CookieOptions, Response } from 'express';
import { ACCESS_TOKEN_COOKIE, REFRESH_COOKIE_PATH, REFRESH_TOKEN_COOKIE } from '../../config/auth.constants.js';
import type { AccessOnlyToken, LoginTokens } from '../../service/auth/auth.service.js';

/**
 * 인증 쿠키 정책
 * - httpOnly : JS(document.cookie)로 읽을 수 없음 → XSS 로 토큰 탈취 방지
 * - sameSite : lax → 다른 사이트에서 보낸 POST/fetch 에는 쿠키가 실리지 않음 (CSRF 1차 방어)
 * - secure   : HTTPS 에서만 전송 (운영 COOKIE_SECURE=true)
 * - refresh 쿠키 path=/api/auth → 재발급·로그아웃 API 에만 전송되어 노출 범위 최소화
 * - 로그인 상태 유지 X → refresh 쿠키에 maxAge 를 주지 않아 브라우저 종료 시 삭제(세션 쿠키)
 */
const base = (secure: boolean): CookieOptions => ({ httpOnly: true, sameSite: 'lax', secure });

export function setAuthCookies(res: Response, tokens: LoginTokens, secure: boolean) {
  res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, { ...base(secure), path: '/', maxAge: tokens.accessTtl * 1000 });
  res.cookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    ...base(secure),
    path: REFRESH_COOKIE_PATH,
    ...(tokens.remember ? { maxAge: tokens.refreshTtl * 1000 } : {}),
  });
}

/** Access 쿠키만 교체 (Refresh 쿠키는 그대로) — 비밀번호 변경·다른 기기 로그아웃 (STEP 10) */
export function setAccessCookie(res: Response, token: AccessOnlyToken, secure: boolean) {
  res.cookie(ACCESS_TOKEN_COOKIE, token.accessToken, { ...base(secure), path: '/', maxAge: token.accessTtl * 1000 });
}

export function clearAuthCookies(res: Response, secure: boolean) {
  res.clearCookie(ACCESS_TOKEN_COOKIE, { ...base(secure), path: '/' });
  res.clearCookie(REFRESH_TOKEN_COOKIE, { ...base(secure), path: REFRESH_COOKIE_PATH });
}
