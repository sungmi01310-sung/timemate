import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { Strategy } from 'passport-local';
import { AuthService } from '../../../service/auth/auth.service.js';
import type { JwtPayload } from '../../../type/auth.type.js';

/**
 * Local 전략 (학원 LocalStrategy 재사용)
 * LocalAuthGuard → 이 전략의 validate() 실행 → 반환값이 req.user 가 된다.
 * 검증 로직 자체는 AuthService 에 두고, 전략은 "요청에서 값을 꺼내 전달"하는 역할만 한다. (SRP)
 */
@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy, 'local') {
  constructor(private readonly authService: AuthService) {
    super({
      usernameField: 'memberEmail',
      passwordField: 'memberPassword',
      passReqToCallback: true, // 로그인 시도 제한에 IP 사용
    });
  }

  async validate(req: Request, memberEmail: string, memberPassword: string): Promise<JwtPayload> {
    return this.authService.validateMember(memberEmail, memberPassword, req.ip ?? 'unknown');
  }
}
