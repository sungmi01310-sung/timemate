import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { INVALID_CREDENTIALS_MESSAGE } from '../../../config/auth.constants.js';

/**
 * "local" 전략을 실행시키는 Guard (학원 코드 재사용)
 * 이메일/비밀번호 필드가 비어 있을 때 passport 기본 메시지 대신 공통 메시지를 사용한다.
 */
@Injectable()
export class LocalAuthGuard extends AuthGuard('local') {
  handleRequest<TUser>(err: unknown, user: TUser | false): TUser {
    if (err instanceof HttpException) throw err; // 401 / 429 / 503
    if (err || !user) throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    return user;
  }
}
