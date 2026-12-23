import { Controller, ForbiddenException, Get, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MemberRole } from '@prisma/client';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { PresenceService } from '../../service/chat/presence.service.js';
import { SocketMetrics } from '../../service/chat/socket-metrics.service.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 실시간 통신 상태 (STEP 14) — 이 서버 프로세스의 연결 수·메시지 처리 지표·Redis adapter 연결 상태.
 * 숫자만 돌려준다 (회원 정보·메시지 본문 없음). 관리자만 볼 수 있고,
 * 개발·부하 테스트 인스턴스에서는 REALTIME_METRICS_OPEN=true 로 로그인 회원 누구나 볼 수 있게 한다.
 */
@ApiTags('Health')
@ApiCookieAuth('accessToken')
@UseGuards(JwtAuthGuard)
@Controller('health')
export class RealtimeStatusController {
  constructor(
    private readonly metrics: SocketMetrics,
    private readonly presence: PresenceService,
  ) {}

  @ApiOperation({
    summary: '실시간 통신 지표 (관리자)',
    description:
      '활성 연결·메시지 저장 성공/실패/중복·ACK 처리 시간 p50/p95·Redis adapter 상태 (서버 프로세스 기준)',
  })
  @Get('realtime')
  realtime(@CurrentMember() member: AuthMember) {
    if (
      member.memberRole !== MemberRole.ADMIN &&
      process.env.REALTIME_METRICS_OPEN !== 'true'
    )
      throw new ForbiddenException('관리자만 볼 수 있어요.');
    return new ApiResponse(true, '실시간 통신 상태', {
      serverId: this.presence.serverId,
      local: this.presence.localStats(),
      ...this.metrics.snapshot(),
    });
  }
}
