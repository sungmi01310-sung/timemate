import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthMember } from '../type/auth.type.js';

/**
 * JwtAuthGuard 를 통과한 요청에서 로그인 회원 정보를 꺼낸다.
 * 사용: me(@CurrentMember() member: AuthMember)
 * → 회원 ID 를 URL 파라미터로 받지 않으므로 다른 사용자의 정보에 접근할 수 없다.
 */
export const CurrentMember = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthMember => {
  const request = ctx.switchToHttp().getRequest<{ user: AuthMember }>();
  return request.user;
});
