import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';

/** 예약·거래·지갑 이벤트 이름 — ChatGateway(STEP 7)·NotificationTriggers(STEP 11)가 구독한다 */
export type TradeEventName =
  | 'booking.requested' // STEP 6 신청
  | 'booking.accepted'
  | 'booking.rejected'
  | 'trade.confirmed'
  | 'trade.started'
  | 'trade.completionRequested'
  | 'trade.completed'
  | 'trade.cancelled'
  | 'trade.disputed'
  | 'wallet.updated';

export interface TradeEventPayload {
  bookingId?: number;
  /** 이 이벤트를 받아야 하는 회원 */
  memberIds: number[];
  /** 이벤트를 일으킨 회원 */
  actorId?: number;
  // ── STEP 15 (Outbox 로 발행된 이벤트에만 있음) ──
  /** 이벤트 ID (UUID) — 받는 쪽 중복 제거 */
  eventId?: string;
  /** 거래별 증가 버전 (상태 이력 id) — 늦게 온 과거 이벤트 무시 */
  version?: number;
  /** 이벤트 시점 예약 상태 */
  status?: string;
  /** 발생 시각 (ISO) */
  occurredAt?: string;
}

/**
 * 거래 이벤트 버스 (Node 기본 EventEmitter — 추가 라이브러리 없음)
 *
 * STEP 15 부터 서비스는 이 버스에 직접 emit 하지 않는다.
 * 거래 트랜잭션 안에서 Outbox(tbl_outbox_event)에 기록하고, 커밋 후 OutboxWorker 가 여기로 발행한다.
 * → 롤백된 변경은 이벤트가 없고, 커밋 직후 서버가 죽어도 다른 서버(또는 재시작 후)의 워커가 발행한다.
 * 같은 이벤트가 두 번 발행될 수 있다(발행 후 완료 기록 전 종료) — 구독자는 eventId·version·DB 키로 중복을 견딘다.
 */
@Injectable()
export class TradeEvents {
  private readonly emitter = new EventEmitter();
  private readonly logger = new Logger('TradeEvents');

  emit(name: TradeEventName, payload: TradeEventPayload) {
    this.logger.log(`${name} booking=${payload.bookingId ?? '-'} v=${payload.version ?? '-'} event=${payload.eventId ?? '-'}`);
    this.emitter.emit(name, payload);
  }

  on(name: TradeEventName, listener: (payload: TradeEventPayload) => void) {
    this.emitter.on(name, listener);
    return () => this.emitter.off(name, listener);
  }
}
