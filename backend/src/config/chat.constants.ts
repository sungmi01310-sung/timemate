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
export const ACTIVE_CHAT_BOOKING_STATUSES = ['PENDING', 'ACCEPTED', 'CONFIRMED', 'DISPUTED'] as const;
