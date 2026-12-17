import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService, type HealthStatus } from './app.service.js';

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  /** GET /api/health — 서버·MySQL·Redis 연결 확인 */
  @ApiOperation({ summary: '서버 상태 확인 (MySQL · Redis 포함)' })
  @Get('health')
  health(): Promise<HealthStatus> {
    return this.appService.health();
  }
}
