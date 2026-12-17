import { Global, Module } from '@nestjs/common';
import { JwtModule as NestJwtModule } from '@nestjs/jwt';
import { JwtTokenService } from '../../service/jwt/jwtToken.service.js';

/**
 * JWT 모듈 (학원 JwtTokenModule 패턴)
 * Access / Refresh 의 Secret 이 서로 다르므로 기본 secret 을 두지 않고
 * JwtTokenService 에서 서명·검증할 때마다 secret 을 명시한다.
 */
@Global()
@Module({
  imports: [NestJwtModule.register({})],
  providers: [JwtTokenService],
  exports: [NestJwtModule, JwtTokenService],
})
export class JwtTokenModule {}
