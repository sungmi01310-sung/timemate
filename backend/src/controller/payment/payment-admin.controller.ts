import { Controller, ForbiddenException, Get, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MemberRole } from '@prisma/client';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { PaymentMetrics } from '../../service/payment/payment-metrics.service.js';
import { ReconciliationService } from '../../service/payment/reconciliation.service.js';
import { OutboxService } from '../../service/payment/outbox.service.js';
import type { AuthMember } from '../../type/auth.type.js';

/** 관리자 또는 지표 공개 설정(개발·테스트 인스턴스) */
function assertOperator(member: AuthMember) {
  if (
    member.memberRole !== MemberRole.ADMIN &&
    process.env.REALTIME_METRICS_OPEN !== 'true'
  ) {
    throw new ForbiddenException('관리자만 볼 수 있어요.');
  }
}

/**
 * 결제 운영 API (STEP 15) — 조회 전용. 잔액을 바꾸는 운영 API 는 없다.
 */
@ApiTags('Health')
@ApiCookieAuth('accessToken')
@UseGuards(JwtAuthGuard)
@Controller()
export class PaymentAdminController {
  constructor(
    private readonly metrics: PaymentMetrics,
    private readonly reconciliation: ReconciliationService,
    private readonly outbox: OutboxService,
  ) {}

  @ApiOperation({
    summary: '결제 지표 (관리자)',
    description:
      '이 서버 프로세스 기준: 요청·성공·실패, 멱등 재응답, 재시도(교착·잠금 대기), 중복 차단, 작업별 처리 시간 p50/p95, Outbox 발행 지연',
  })
  @Get('health/payments')
  async health(@CurrentMember() member: AuthMember) {
    assertOperator(member);
    return new ApiResponse(true, '결제 지표', {
      ...this.metrics.snapshot(),
      outboxWorker: this.outbox.enabled,
      outboxBacklog: await this.outbox.backlog(),
    });
  }

  @ApiOperation({
    summary: '코인 정합성 점검 (관리자)',
    description:
      '지갑·원장·잠금·정산 무결성 조건과 총량 보존을 읽기 전용으로 확인합니다. 불일치를 자동으로 고치지 않습니다.',
  })
  @Get('admin/payments/reconciliation')
  async reconcile(@CurrentMember() member: AuthMember) {
    assertOperator(member);
    return new ApiResponse(
      true,
      '정합성 점검 결과',
      await this.reconciliation.run(),
    );
  }
}
