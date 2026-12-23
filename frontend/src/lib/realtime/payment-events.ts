/**
 * 결제 실시간 이벤트(trade:updated · wallet:updated) 중복·역순 걸러내기 (STEP 15)
 *
 * 서버는 Outbox 로 "최소 1회" 전달하므로 같은 이벤트가 두 번 올 수 있고, 서버가 여러 대면 순서가 바뀔 수도 있다.
 * - eventId 가 이미 본 것이면 무시
 * - 같은 예약에서 이미 받은 version(상태 이력 id)보다 작으면 오래된 이벤트로 보고 무시 (같은 version 은 허용: 확정 = 거래 + 지갑 이벤트)
 * 이벤트 값은 여전히 "바뀌었다"는 신호로만 쓰고, 화면 숫자는 REST 로 다시 조회한다.
 *
 * 리스너마다 따로 만든다 — 같은 소켓 이벤트를 여러 화면이 각각 받아야 하므로 전역으로 공유하지 않는다.
 */
export interface PaymentEventMeta {
  bookingId?: number | null;
  eventId?: string | null;
  version?: number | null;
}

const MAX_SEEN = 500;

export function createPaymentEventFilter() {
  const seen = new Set<string>();
  const latest = new Map<string, number>();

  return function isFresh(channel: string, e: PaymentEventMeta | undefined): boolean {
    if (!e) return true;
    if (e.eventId) {
      if (seen.has(e.eventId)) return false;
      seen.add(e.eventId);
      if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value as string);
    }
    if (e.bookingId != null && typeof e.version === "number") {
      const k = `${channel}:${e.bookingId}`;
      const last = latest.get(k);
      if (last !== undefined && e.version < last) return false;
      latest.set(k, e.version);
    }
    return true;
  };
}
