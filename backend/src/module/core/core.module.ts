import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RedisModule } from '../redis/redis.module.js';
import { JwtTokenModule } from '../jwt/jwt.module.js';
import { SessionEvents } from '../../service/auth/session.events.js';

/**
 * 전역 인프라 모듈 (학원 CoreModule 패턴)
 * 설정(.env) · Prisma(MySQL) · Redis · JWT · 세션 이벤트를 한곳에서 등록하고 모든 모듈에 공개한다.
 */
@Global()
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }), PrismaModule, RedisModule, JwtTokenModule],
  providers: [SessionEvents],
  exports: [PrismaModule, RedisModule, JwtTokenModule, SessionEvents],
})
export class CoreModule {}
