import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  TradeEvents,
  type TradeEventName,
  type TradeEventPayload,
} from '../booking/trade.events.js';
import { MailQueue, type TradeMailTemplate } from './mail-queue.service.js';
import { describeError } from '../../common/util/error-log.util.js';

/**
 * 거래 이벤트 → 안내 메일 등록 (STEP 16)
 *
 * 실시간 알림을 모두 메일로 보내지 않는다. 중요한 4가지만:
 * - 재능 신청 접수 (제공자에게)
 * - 예약 확정 (양쪽)
 * - 예약 취소 (취소하지 않은 상대에게)
 * - 거래 완료 (신청자: 거래 완료 / 제공자: Time Coin 정산 완료)
 *
 * 이벤트는 Outbox 로 커밋 후 발행된 것만 받는다 (eventId 가 있는 것). 등록은 eventId 기반 UNIQUE 로 중복이 막힌다.
 * 등록에 실패해도 거래에는 아무 영향이 없다.
 */
@Injectable()
export class TradeMailListener implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('TradeMail');
  private readonly off: (() => void)[] = [];

  constructor(
    private readonly events: TradeEvents,
    private readonly prisma: PrismaService,
    private readonly queue: MailQueue,
  ) {}

  onModuleInit() {
    const watch: TradeEventName[] = [
      'booking.requested',
      'trade.confirmed',
      'trade.cancelled',
      'trade.completed',
    ];
    for (const name of watch)
      this.off.push(this.events.on(name, (p) => void this.handle(name, p)));
  }

  onModuleDestroy() {
    for (const off of this.off) off();
  }

  async handle(name: TradeEventName, p: TradeEventPayload) {
    if (!p.bookingId || !p.eventId) return;
    try {
      const b = await this.prisma.booking.findUnique({
        where: { id: p.bookingId },
        select: { requesterId: true, providerId: true },
      });
      if (!b) return;
      const jobs: [number, TradeMailTemplate][] = [];
      if (name === 'booking.requested')
        jobs.push([b.providerId, 'BOOKING_REQUESTED']);
      if (name === 'trade.confirmed')
        jobs.push(
          [b.requesterId, 'BOOKING_CONFIRMED'],
          [b.providerId, 'BOOKING_CONFIRMED'],
        );
      if (name === 'trade.cancelled') {
        for (const id of [b.requesterId, b.providerId])
          if (id !== p.actorId) jobs.push([id, 'BOOKING_CANCELLED']);
      }
      if (name === 'trade.completed')
        jobs.push(
          [b.requesterId, 'TRADE_COMPLETED'],
          [b.providerId, 'SETTLEMENT_COMPLETED'],
        );
      for (const [memberId, template] of jobs) {
        await this.queue.enqueue({
          template,
          bookingId: p.bookingId,
          memberId,
          sourceEventId: p.eventId,
        });
      }
    } catch (e) {
      this.logger.warn(
        `거래 메일 등록 실패 booking=${p.bookingId}: ${describeError(e).split('\n')[0]}`,
      );
    }
  }
}
