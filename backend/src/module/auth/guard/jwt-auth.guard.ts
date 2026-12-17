import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * "jwt" 전략을 실행시키는 Guard — 로그인이 필요한 API 에 @UseGuards(JwtAuthGuard)
 * 토큰이 없거나 만료·위조된 경우 401, Redis 장애 등은 해당 상태 코드 그대로 전달
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser>(err: unknown, user: TUser | false, info: unknown): TUser {
    if (err instanceof HttpException) throw err;
    if (err || !user) {
      const expired = info instanceof Error && info.name === 'TokenExpiredError';
      throw new UnauthorizedException(expired ? '로그인이 만료되었습니다.' : '로그인이 필요합니다.');
    }
    return user;
  }
}
