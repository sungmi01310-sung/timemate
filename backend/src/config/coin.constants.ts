/**
 * Time Coin 정책 (STEP 8 승인안)
 * - 단위: 정수 Time Coin (1시간 = 1 TC, 진행 시간은 60분 단위라 항상 정수)
 * - 신규 회원 초기 지급 3 TC — 회원당 1회 (원장 idempotencyKey 로 보장)
 * - 현금 충전·출금·외부 전송 없음
 */
export const INITIAL_GRANT_COINS = 3;

/** 원장 중복 방지 키 — 같은 키는 DB UNIQUE 제약으로 두 번 기록될 수 없다 */
export const LEDGER_KEY = {
  initialGrant: (memberId: number) => `grant:initial:${memberId}`,
  lock: (bookingId: number) => `lock:${bookingId}`,
  refund: (bookingId: number) => `refund:${bookingId}`,
  settleOut: (bookingId: number) => `settle-out:${bookingId}`,
  settleIn: (bookingId: number) => `settle-in:${bookingId}`,
  withdrawForfeit: (memberId: number) => `withdraw:forfeit:${memberId}`,
};

/** 원장 조회 필터 (화면 용어 → LedgerType) */
export const LEDGER_FILTER = {
  earn: ['SETTLE_EARN'],
  spend: ['SETTLE_SPEND'],
  lock: ['LOCK'],
  refund: ['REFUND'],
  grant: ['INITIAL_GRANT'],
} as const;
export type LedgerFilter = keyof typeof LEDGER_FILTER;

export const STATISTICS_RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
export type StatisticsRange = keyof typeof STATISTICS_RANGES;
