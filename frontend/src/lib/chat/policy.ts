/** 채팅 정책 — 서버(backend/src/config/chat.constants.ts)와 값을 맞춘다. 최종 검증은 서버가 한다. */

export const CHAT_MESSAGE_MAX = 1000;
export const CHAT_PAGE_SIZE = 30;

/** 입력 중 이벤트: 3초에 한 번만 보내고, 받은 쪽은 5초 뒤 자동으로 지운다 */
export const TYPING_THROTTLE_MS = 3000;
export const TYPING_EXPIRE_MS = 5000;

/** 메시지 전송 ack 대기 */
export const SEND_TIMEOUT_MS = 10_000;

/** 화면 맨 아래에서 이 거리(px) 안이면 "맨 아래를 보고 있다"고 본다 */
export const NEAR_BOTTOM_PX = 120;

export const ROOM_FILTERS = [
  { value: "all", label: "전체" },
  { value: "unread", label: "안 읽음" },
  { value: "active", label: "진행 중" },
] as const;

/** 같은 사람이 이 시간(ms) 안에 연속으로 보낸 메시지는 프로필을 묶어 보여준다 */
export const GROUP_GAP_MS = 5 * 60_000;
