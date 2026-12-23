/** 채팅 정책 상수 — 프론트(frontend/src/lib/chat/policy.ts)와 값을 맞춘다 */

/** 메시지 길이 (앞뒤 공백 제거 후) */
export const CHAT_MESSAGE_MAX = 1000;

/** 연속 전송 제한: 회원당 10초에 10건 (Redis 카운터) */
export const CHAT_SEND_LIMIT = 10;
export const CHAT_SEND_WINDOW_SECONDS = 10;

/** 메시지 조회 한 번에 최대 개수 */
export const CHAT_PAGE_DEFAULT = 30;
export const CHAT_PAGE_MAX = 50;

/** clientMessageId 형식 (UUID 등) */
export const CLIENT_MESSAGE_ID_REGEX = /^[A-Za-z0-9_-]{8,64}$/;

/** 서버 측 입력 중 이벤트 최소 간격 (클라이언트는 3초 throttle) */
export const TYPING_MIN_INTERVAL_MS = 1000;

/** 예약이 이 상태면 채팅방은 읽기 전용 (거절·취소된 거래) */
export const READ_ONLY_BOOKING_STATUSES = ['REJECTED', 'CANCELLED'] as const;

/** 진행 중으로 보는 상태 (목록 필터 active) */
export const ACTIVE_CHAT_BOOKING_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'CONFIRMED',
  'DISPUTED',
] as const;

/* ── STEP 14 실시간 통신 ─────────────────────────────── */

/** 접속 상태 항목 수명 — 서버가 이 시간 동안 heartbeat 를 못 하면(비정상 종료) 오프라인으로 정리 */
export const PRESENCE_SOCKET_TTL_MS = 60_000;
/** 각 서버가 자기 소켓 항목을 연장하는 주기 */
export const PRESENCE_HEARTBEAT_MS = 20_000;
/** 만료된 접속 항목 정리 주기 */
export const PRESENCE_SWEEP_MS = 15_000;
/** 마지막 접속 시각 보관 기간 */
export const PRESENCE_LAST_SEEN_TTL_SECONDS = 30 * 24 * 3600;

/** 회원 1명의 동시 소켓 연결 상한 (탭·기기 합계) — 넘으면 새 연결 거절 */
export const MAX_SOCKETS_PER_MEMBER = 10;

/** 연결 1개의 이벤트 빈도 제한 (join·leave·read·send 등, 입력 중 제외): 10초에 60건 */
export const SOCKET_EVENT_LIMIT = 60;
export const SOCKET_EVENT_WINDOW_MS = 10_000;

/** Redis adapter — 다른 서버 응답을 기다리는 최대 시간 (fetchSockets 등) */
export const ADAPTER_REQUEST_TIMEOUT_MS = 3000;
