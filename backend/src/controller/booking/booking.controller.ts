import { Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Response } from 'express';
import { parseIdempotencyKey } from '../../service/payment/idempotency.service.js';
import { IDEMPOTENCY_HEADER } from '../../config/payment.constants.js';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BookingService } from '../../service/booking/booking.service.js';
import { TradeService } from '../../service/booking/trade.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { BookingListQuery, CancelBookingDTO, CreateBookingDTO, DisputeBookingDTO, RejectBookingDTO } from '../../domain/dto/booking.dto.js';
import { BookingDetailResponse, BookingPageResponse } from '../../domain/response/booking.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/** 결제 API 공통 — Idempotency-Key (STEP 15) */
const IDEMPOTENCY_DOC = {
  name: 'Idempotency-Key',
  required: false,
  description:
    '같은 버튼 동작의 재시도에 같은 값을 보내면(영문·숫자·-·_ 8~64자) 처음 처리 결과를 그대로 돌려줍니다(응답 헤더 Idempotent-Replayed: true). ' +
    '같은 키에 다른 요청 내용이면 422 IDEMPOTENCY_CONFLICT. 키가 없어도 거래당 잠금·정산·반환은 DB 제약으로 한 번만 일어납니다.',
};

function markReplay(res: Response, replayed: boolean) {
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
}

/**
 * 재능 신청·예약 API — /api/bookings/*
 * 모든 API 로그인 필요. 신청자·제공자는 JWT 회원 ID 와 재능 정보로만 결정한다.
 * 당사자가 아닌 예약은 존재 여부도 알려주지 않는다(404).
 */
@ApiTags('Bookings (신청·예약)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
@Controller('bookings')
export class BookingController {
  constructor(
    private readonly bookingService: BookingService,
    private readonly tradeService: TradeService,
  ) {}

  @ApiOperation({
    summary: '재능 신청',
    description:
      '상태는 PENDING(수락 대기)으로 생성됩니다. 필요 코인은 서버가 계산해 기록하고, 실제 잠금은 거래 확정(POST /bookings/:id/confirm) 때 합니다. ' +
      '같은 시간에 제공자 또는 신청자의 다른 신청·예약이 있으면 409.',
  })
  @ApiWrappedResponse(201, '신청 완료', BookingDetailResponse, '신청이 접수되었어요. 제공자의 수락을 기다려 주세요.')
  @ApiErrorResponse(400, '입력값·일정 오류', '제공자의 예약 가능 시간이 아니에요. 일정을 다시 선택해 주세요.')
  @ApiErrorResponse(404, '없는 재능', '재능을 찾을 수 없어요.')
  @ApiErrorResponse(409, '시간 중복', '방금 다른 신청이 접수되어 이 시간은 마감되었어요. 다른 시간을 선택해 주세요.')
  @Post()
  async create(@CurrentMember() member: AuthMember, @Body() dto: CreateBookingDTO) {
    return new ApiResponse(true, '신청이 접수되었어요. 제공자의 수락을 기다려 주세요.', await this.bookingService.create(member.id, dto));
  }

  @ApiOperation({ summary: '보낸 신청 목록', description: '내가 신청한 내역 (최신 신청순)' })
  @ApiWrappedResponse(200, '목록', BookingPageResponse)
  @Get('me')
  async sent(@CurrentMember() member: AuthMember, @Query() query: BookingListQuery) {
    return new ApiResponse(true, '보낸 신청 목록입니다.', await this.bookingService.list(member.id, 'REQUESTER', query));
  }

  @ApiOperation({ summary: '내 거래 전체 목록', description: '받은 신청 + 보낸 신청 (최신 신청순). status 또는 statusGroup 으로 거를 수 있습니다.' })
  @ApiWrappedResponse(200, '목록', BookingPageResponse)
  @Get('all')
  async all(@CurrentMember() member: AuthMember, @Query() query: BookingListQuery) {
    return new ApiResponse(true, '거래 목록입니다.', await this.bookingService.list(member.id, 'ALL', query));
  }

  @ApiOperation({ summary: '받은 신청 목록', description: '내 재능에 들어온 신청 (최신 신청순)' })
  @ApiWrappedResponse(200, '목록', BookingPageResponse)
  @Get('received')
  async received(@CurrentMember() member: AuthMember, @Query() query: BookingListQuery) {
    return new ApiResponse(true, '받은 신청 목록입니다.', await this.bookingService.list(member.id, 'PROVIDER', query));
  }

  @ApiOperation({ summary: '신청 상세', description: '상태 변경 이력 포함. 신청자·제공자만 조회 가능.' })
  @ApiWrappedResponse(200, '상세', BookingDetailResponse)
  @ApiErrorResponse(404, '없음 또는 당사자 아님', '신청 내역을 찾을 수 없어요.')
  @Get(':id')
  async detail(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '신청 상세입니다.', await this.bookingService.detail(id, member.id));
  }

  @ApiOperation({ summary: '신청 수락 (제공자)', description: 'PENDING → ACCEPTED. 코인 잠금 전이므로 "예약 확정"이 아닌 "수락됨" 상태입니다. 신청자가 확정하면 CONFIRMED.' })
  @ApiWrappedResponse(200, '수락 완료', BookingDetailResponse, '신청을 수락했어요.')
  @ApiErrorResponse(403, '제공자 아님', '신청을 받은 제공자만 처리할 수 있어요.')
  @ApiErrorResponse(404, '없음 또는 당사자 아님', '신청 내역을 찾을 수 없어요.')
  @ApiErrorResponse(409, '이미 처리됨·시작 시간 지남', '이미 처리된 신청이에요. (현재 상태: 취소됨)')
  @Patch(':id/accept')
  async accept(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '신청을 수락했어요.', await this.bookingService.accept(id, member.id));
  }

  @ApiOperation({ summary: '신청 거절 (제공자)', description: 'PENDING → REJECTED. 거절 사유는 선택(200자).' })
  @ApiWrappedResponse(200, '거절 완료', BookingDetailResponse, '신청을 거절했어요.')
  @ApiErrorResponse(403, '제공자 아님', '신청을 받은 제공자만 처리할 수 있어요.')
  @ApiErrorResponse(404, '없음 또는 당사자 아님', '신청 내역을 찾을 수 없어요.')
  @ApiErrorResponse(409, '이미 처리됨', '이미 처리된 신청이에요. (현재 상태: 수락됨)')
  @Patch(':id/reject')
  async reject(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember, @Body() dto: RejectBookingDTO) {
    return new ApiResponse(true, '신청을 거절했어요.', await this.bookingService.reject(id, member.id, dto.reason));
  }

  @ApiOperation({
    summary: '신청 취소 (신청자·제공자)',
    description:
      '시작 시간 전까지만 가능. 신청자: PENDING·ACCEPTED·CONFIRMED / 제공자: CONFIRMED. ' +
      'CONFIRMED(코인 잠금) 상태를 취소하면 같은 트랜잭션에서 잠긴 코인을 신청자에게 전액 반환합니다(위약금 없음). ' +
      '시작 후에는 취소 대신 문제 신고를 이용합니다.',
  })
  @ApiWrappedResponse(200, '취소 완료', BookingDetailResponse, '예약을 취소했어요. 잠겨 있던 2 TC 가 반환되었어요.')
  @ApiErrorResponse(403, '권한 없음', '확정 전 신청은 신청한 회원만 취소할 수 있어요. 제공자는 수락 전 거절을 이용해 주세요.')
  @ApiErrorResponse(404, '없음 또는 당사자 아님', '신청 내역을 찾을 수 없어요.')
  @ApiErrorResponse(409, '이미 처리됨·시작 시간 지남', '이미 시작 시간이 지나 취소할 수 없어요. 문제가 있었다면 문제 신고를 이용해 주세요.')
  @ApiHeader(IDEMPOTENCY_DOC)
  @Patch(':id/cancel')
  async cancel(
    @Param('id', ParseIntPipe) id: number,
    @CurrentMember() member: AuthMember,
    @Body() dto: CancelBookingDTO,
    @Headers(IDEMPOTENCY_HEADER) key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const run = await this.tradeService.cancel(id, member.id, dto.reason, parseIdempotencyKey(key));
    markReplay(res, run.replayed);
    const { booking } = run;
    const refunded = run.result.refunded;
    const message = refunded ? `예약을 취소했어요. 잠겨 있던 ${refunded} TC 가 반환되었어요.` : '신청을 취소했어요.';
    return new ApiResponse(true, message, booking);
  }

  // ───────────────────────── STEP 8 거래 ─────────────────────────

  @ApiOperation({
    summary: '거래 확정 (신청자) — 코인 LOCK',
    description:
      'ACCEPTED → CONFIRMED. 서버가 예약에 저장된 필요 코인만큼 신청자의 사용 가능 코인을 잠금 코인으로 옮깁니다. ' +
      '예약 행·지갑 행을 SELECT … FOR UPDATE 로 잠그고 조건부 UPDATE(available >= 필요 코인)로 차감하므로 동시 확정에도 잔액이 음수가 되지 않습니다. ' +
      '요청 본문은 받지 않습니다(금액·회원은 서버가 결정).',
  })
  @ApiWrappedResponse(200, '확정 완료', BookingDetailResponse, '거래가 확정되었어요. 2 TC 가 잠금 처리되었어요.')
  @ApiErrorResponse(403, '신청자 아님', '신청한 회원만 거래를 확정할 수 있어요.')
  @ApiErrorResponse(404, '없음 또는 당사자 아님', '신청 내역을 찾을 수 없어요.')
  @ApiErrorResponse(409, '코인 부족·이미 처리됨', '사용 가능한 Time Coin 이 부족해요. (필요 2 TC / 사용 가능 1 TC)')
  @ApiHeader(IDEMPOTENCY_DOC)
  @Post(':id/confirm')
  @HttpCode(200)
  async confirm(
    @Param('id', ParseIntPipe) id: number,
    @CurrentMember() member: AuthMember,
    @Headers(IDEMPOTENCY_HEADER) key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const run = await this.tradeService.confirm(id, member.id, parseIdempotencyKey(key));
    markReplay(res, run.replayed);
    const { booking } = run;
    return new ApiResponse(true, `거래가 확정되었어요. ${booking.requiredTimeCoin} TC 가 잠금 처리되었어요.`, booking);
  }

  @ApiOperation({
    summary: '완료 확인 (신청자·제공자)',
    description:
      '예약 시작 시각 이후 CONFIRMED 거래에서 본인의 완료 확인을 기록합니다. 한쪽만 확인하면 상태는 CONFIRMED 그대로(정산 대기). ' +
      '양쪽이 모두 확인하는 순간 같은 트랜잭션에서 잠긴 코인을 제공자에게 정산하고 COMPLETED 로 바꿉니다. ' +
      '이미 확인했거나 이미 정산된 거래에 다시 요청하면 아무것도 바꾸지 않고 현재 상태를 반환합니다(중복 정산 없음).',
  })
  @ApiWrappedResponse(200, '확인 완료', BookingDetailResponse, '완료 확인을 했어요. 상대방이 확인하면 정산돼요.')
  @ApiErrorResponse(404, '없음 또는 당사자 아님', '신청 내역을 찾을 수 없어요.')
  @ApiErrorResponse(409, '시작 전·분쟁 중·처리 불가 상태', '예약 시작 시각 이후에 완료 확인을 할 수 있어요.')
  @ApiHeader(IDEMPOTENCY_DOC)
  @Post(':id/complete')
  @HttpCode(200)
  async complete(
    @Param('id', ParseIntPipe) id: number,
    @CurrentMember() member: AuthMember,
    @Headers(IDEMPOTENCY_HEADER) key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const run = await this.tradeService.complete(id, member.id, parseIdempotencyKey(key));
    markReplay(res, run.replayed);
    const { booking } = run;
    const settled = run.result.settled;
    const message = settled
      ? `양측 완료 확인으로 ${booking.requiredTimeCoin} TC 가 정산되었어요.`
      : booking.status === 'COMPLETED'
        ? '이미 정산이 끝난 거래예요.'
        : '완료 확인을 했어요. 상대방이 확인하면 정산돼요.';
    return new ApiResponse(true, message, booking);
  }

  @ApiOperation({
    summary: '문제 신고 (신청자·제공자) — 정산 보류',
    description:
      '예약 시작 시각 이후 CONFIRMED 거래를 DISPUTED 로 바꾸고 신고 내용을 저장합니다. 잠긴 코인은 그대로 보류됩니다. ' +
      '본인이 이미 완료 확인을 했다면 신고할 수 없습니다. 운영자 해결 API 는 관리자 권한 검증이 준비되지 않아 아직 제공하지 않습니다.',
  })
  @ApiWrappedResponse(200, '신고 접수', BookingDetailResponse, '문제 신고가 접수되었어요. 확인이 끝날 때까지 정산이 보류돼요.')
  @ApiErrorResponse(400, '입력값 오류', '상세 내용은 5~1000자로 입력해 주세요.')
  @ApiErrorResponse(404, '없음 또는 당사자 아님', '신청 내역을 찾을 수 없어요.')
  @ApiErrorResponse(409, '처리 불가 상태', '시작 전에는 문제 신고 대신 거래를 취소할 수 있어요.')
  @Post(':id/dispute')
  @HttpCode(200)
  async dispute(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember, @Body() dto: DisputeBookingDTO) {
    const booking = await this.tradeService.dispute(id, member.id, dto.reason, dto.description);
    return new ApiResponse(true, '문제 신고가 접수되었어요. 확인이 끝날 때까지 정산이 보류돼요.', booking);
  }
}
