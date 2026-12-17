import { Test, type TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaService } from './service/prisma/prisma.service.js';
import { RedisService } from './service/redis/redis.service.js';

describe('AppController', () => {
  let appController: AppController;
  const prisma = { $queryRaw: vi.fn() };
  const redis = { ping: vi.fn() };

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService, { provide: PrismaService, useValue: prisma }, { provide: RedisService, useValue: redis }],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  it('MySQL·Redis 가 모두 연결되면 ok', async () => {
    prisma.$queryRaw.mockResolvedValue([1]);
    redis.ping.mockResolvedValue('PONG');
    await expect(appController.health()).resolves.toMatchObject({ status: 'ok', service: 'timemate-api', mysql: 'up', redis: 'up' });
  });

  it('Redis 장애 시 degraded', async () => {
    prisma.$queryRaw.mockResolvedValue([1]);
    redis.ping.mockRejectedValue(new Error('down'));
    await expect(appController.health()).resolves.toMatchObject({ status: 'degraded', redis: 'down' });
  });
});
