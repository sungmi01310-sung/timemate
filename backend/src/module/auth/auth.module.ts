import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { MemberModule } from '../member/member.module.js';
import { AuthController } from '../../controller/auth/auth.controller.js';
import { AuthService } from '../../service/auth/auth.service.js';
import { WithdrawalService } from '../../service/auth/withdrawal.service.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { LocalStrategy } from './strategy/local.strategy.js';
import { JwtStrategy } from './strategy/jwt.strategy.js';
import { SocialAuthController } from '../../controller/auth/social-auth.controller.js';
import { SocialAuthService } from '../../service/auth/social/social-auth.service.js';
import { SocialProviderRegistry } from '../../service/auth/social/social-providers.js';

/**
 * 인증 모듈 (학원 AuthModule 패턴)
 * - PassportModule: session 없이(JWT 사용) 전략 등록
 * - LocalStrategy(로그인), JwtStrategy(로그인 필요 API)
 * - 소셜 로그인(STEP 13): SocialAuthService + 공급자 클라이언트(SocialProviderRegistry)
 *   카카오·네이버·구글은 Passport 전략 대신 서버 측 OAuth 구현 — 이유는 docs/AUTH_ARCHITECTURE.md
 * - JwtTokenService·RedisService·PrismaService 는 CoreModule(전역)에서 주입
 */
@Module({
  imports: [
    MemberModule,
    WalletModule,
    NotificationModule,
    PassportModule.register({ session: false }),
  ],
  controllers: [AuthController, SocialAuthController],
  providers: [
    AuthService,
    WithdrawalService,
    LocalStrategy,
    JwtStrategy,
    SocialAuthService,
    SocialProviderRegistry,
  ],
  exports: [AuthService],
})
export class AuthModule {}
