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

/**
 * 인증 모듈 (학원 AuthModule 패턴)
 * - PassportModule: session 없이(JWT 사용) 전략 등록
 * - LocalStrategy(로그인), JwtStrategy(로그인 필요 API)
 * - JwtTokenService·RedisService·PrismaService 는 CoreModule(전역)에서 주입
 */
@Module({
  imports: [MemberModule, WalletModule, NotificationModule, PassportModule.register({ session: false })],
  controllers: [AuthController],
  providers: [AuthService, WithdrawalService, LocalStrategy, JwtStrategy],
  exports: [AuthService],
})
export class AuthModule {}
