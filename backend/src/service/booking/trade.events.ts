import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';

/** 거래·지갑 이벤트 이름 — STEP 7(WebSocket)·알림에서 구독할 예정 */
export type TradeEventName =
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
}

/**
 * 거래 이벤트 발행기 (Node 기본 EventEmitter — 추가 라이브러리 없음)
 *
 * 반드시 "트랜잭션 커밋 이후"에만 emit 한다.
 * → 롤백된 변경이 알림으로 나가는 일을 막는다. (TradeService 는 transaction() 이 끝난 뒤에 호출)
 * 지금은 로그만 남기고, STEP 7 에서 WebSocket Gateway 가 on() 으로 구독해 실시간 전송한다.
 * 'trade.started' 는 IN_PROGRESS 를 DB 에 저장하지 않으므로 아직 발행하지 않는다 (스케줄러 도입 시 사용).
 */
@Injectable()
export class TradeEvents {
  private readonly emitter = new EventEmitter();
  private readonly logger = new Logger('TradeEvents');

  emit(name: TradeEventName, payload: TradeEventPayload) {
    this.logger.log(`${name} ${JSON.stringify(payload)}`);
    this.emitter.emit(name, payload);
  }

  on(name: TradeEventName, listener: (payload: TradeEventPayload) => void) {
    this.emitter.on(name, listener);
    return () => this.emitter.off(name, listener);
  }
}
