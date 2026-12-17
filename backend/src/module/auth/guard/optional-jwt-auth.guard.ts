import { HttpException, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * 로그인하지 않아도 되지만, 로그인했다면 회원 정보를 쓰는 API 용 (예: 재능 상세의 isOwner)
 * 토큰이 없거나 만료돼도 401 을 내지 않고 req.user = undefined 로 통과시킨다.
 * Redis 장애(503) 같은 서버 오류는 그대로 전달한다.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser>(err: unknown, user: TUser | false): TUser | undefined {
    if (err instanceof HttpException && err.getStatus() >= 500) throw err;
    return user || undefined;
  }
}
