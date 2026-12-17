import { Injectable } from '@nestjs/common';
import { PrismaService } from './service/prisma/prisma.service.js';
import { RedisService } from './service/redis/redis.service.js';

type Dependency = 'up' | 'down';

export interface HealthStatus {
  status: 'ok' | 'degraded';
  service: string;
  time: string;
  mysql: Dependency;
  redis: Dependency;
}

@Injectable()
export class AppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** 서버 + MySQL + Redis 연결 상태 */
  async health(): Promise<HealthStatus> {
    const [mysql, redis] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => 'up' as const, () => 'down' as const),
      this.redis.ping().then(() => 'up' as const, () => 'down' as const),
    ]);
    return {
      status: mysql === 'up' && redis === 'up' ? 'ok' : 'degraded',
      service: 'timemate-api',
      time: new Date().toISOString(),
      mysql,
      redis,
    };
  }
}
