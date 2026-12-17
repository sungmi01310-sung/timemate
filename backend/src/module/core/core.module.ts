import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RedisModule } from '../redis/redis.module.js';
import { JwtTokenModule } from '../jwt/jwt.module.js';

/**
 * 전역 인프라 모듈 (학원 CoreModule 패턴)
 * 설정(.env) · Prisma(MySQL) · Redis · JWT 를 한곳에서 등록하고 모든 모듈에 공개한다.
 */
@Global()
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }), PrismaModule, RedisModule, JwtTokenModule],
  exports: [PrismaModule, RedisModule, JwtTokenModule],
})
export class CoreModule {}
