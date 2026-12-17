import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type RedisClientType } from 'redis';
import { RedisService } from '../../service/redis/redis.service.js';
import { REDIS_CLIENT } from './redis.constants.js';

export { REDIS_CLIENT };

/**
 * Redis 연결 (학원 RedisModule 재사용 + 보강)
 * - disableOfflineQueue: 연결이 끊긴 동안 명령을 쌓아두지 않고 즉시 실패시킨다
 *   → RedisService 에서 503 으로 변환 (인증 검증을 우회하지 않음: fail-closed)
 * - error 리스너: 리스너가 없으면 연결 오류가 프로세스를 종료시킨다
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        const logger = new Logger('Redis');
        const client = createClient({
          url: config.getOrThrow<string>('REDIS_URL'),
          disableOfflineQueue: true,
        });
        client.on('error', (err: Error) => logger.error(`Redis 연결 오류: ${err.message}`));
        await client.connect();
        logger.log('Redis 연결 완료');
        return client;
      },
    },
    RedisService,
  ],
  exports: [REDIS_CLIENT, RedisService],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClientType) {}

  async onApplicationShutdown() {
    if (this.client.isOpen) await this.client.quit();
  }
}
