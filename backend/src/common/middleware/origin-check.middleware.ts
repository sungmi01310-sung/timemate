import { ForbiddenException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF 2차 방어: 상태를 바꾸는 요청(POST/PATCH/PUT/DELETE)의 Origin 헤더 검증
 * - 브라우저는 교차 출처 요청에 Origin 을 항상 붙인다 → 허용 목록에 없으면 403
 * - Origin 이 없는 요청(curl, 서버 간 호출)은 브라우저 쿠키 탈취 시나리오가 아니므로 통과
 * 1차 방어는 SameSite=Lax 쿠키, CORS 허용 목록
 */
export function originCheck(allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins);
  return (req: Request, _res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (SAFE_METHODS.has(req.method) || !origin || allowed.has(origin)) return next();
    next(new ForbiddenException('허용되지 않은 출처의 요청입니다.'));
  };
}
