/**
 * STEP 15 결제 신뢰성 설정 — 코인 단위·정책은 coin.constants.ts (STEP 8) 그대로
 */

/** 결제·거래 API 오류 코드 (응답 본문 code 필드). 메시지는 사용자용 한국어, 내부 DB 정보는 넣지 않는다 */
export type PaymentErrorCode =
  | 'INSUFFICIENT_BALANCE'
  | 'INVALID_COIN_AMOUNT'
  | 'INVALID_TRADE_STATUS'
  | 'TRADE_NOT_FOUND'
  | 'FORBIDDEN'
  | 'COIN_ALREADY_LOCKED'
  | 'ALREADY_SETTLED'
  | 'ALREADY_REFUNDED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'IDEMPOTENCY_KEY_INVALID'
  | 'TRANSACTION_CONFLICT'
  | 'DATABASE_ERROR';

/** 같은 요청을 다시 보내도 되는 오류 (클라이언트는 같은 Idempotency-Key 로 재시도) */
export const PAYMENT_RETRYABLE: Record<PaymentErrorCode, boolean> = {
  INSUFFICIENT_BALANCE: false,
  INVALID_COIN_AMOUNT: false,
  INVALID_TRADE_STATUS: false,
  TRADE_NOT_FOUND: false,
  FORBIDDEN: false,
  COIN_ALREADY_LOCKED: false,
  ALREADY_SETTLED: false,
  ALREADY_REFUNDED: false,
  IDEMPOTENCY_CONFLICT: false,
  IDEMPOTENCY_KEY_INVALID: false,
  TRANSACTION_CONFLICT: true,
  DATABASE_ERROR: true,
};

/** 멱등성 작업 유형 */
export const PAYMENT_OPERATION = {
  confirm: 'booking.confirm',
  complete: 'booking.complete',
  cancel: 'booking.cancel',
  dispute: 'booking.dispute',
} as const;
export type PaymentOperation =
  (typeof PAYMENT_OPERATION)[keyof typeof PAYMENT_OPERATION];

/** Idempotency-Key 헤더 형식 (프론트는 crypto.randomUUID()) */
export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_-]{8,64}$/;
export const IDEMPOTENCY_HEADER = 'idempotency-key';

/**
 * 트랜잭션 재시도 — 교착 상태(1213)·잠금 대기 초과(1205)·Prisma 쓰기 충돌(P2034) 만.
 * 매번 트랜잭션 전체를 처음부터 다시 실행한다 (이전에 읽은 잔액을 재사용하지 않음).
 */
export const TX_RETRY = {
  maxAttempts: 3,
  /** n 번째 재시도 대기 = base × 2^(n-1) + 0~base 무작위 */
  baseDelayMs: 30,
  timeoutMs: 10_000,
};

/** Transactional Outbox 워커 */
export const OUTBOX = {
  pollMs: 1_000,
  batchSize: 50,
  /** 가져간 서버가 이 시간 안에 끝내지 못하면(서버 종료 등) 다른 서버가 다시 가져갈 수 있다 */
  claimMs: 30_000,
  maxAttempts: 10,
  /** 실패 후 대기 = min(2^attempts 초, 60초) */
  maxBackoffMs: 60_000,
};
