/**
 * Socket.IO 이벤트 타입 — 명세: docs/socket-events.md
 * 프론트(frontend/src/lib/chat/types.ts)에 같은 모양을 둔다.
 */
import type {
  ChatMessageResponse,
  ChatRoomSummaryResponse,
} from '../domain/response/chat.response.js';

/**
 * ack 에러 코드 (STEP 7 코드 유지 + STEP 14 세분화)
 * retryable: 같은 요청(같은 clientMessageId)을 다시 보내도 되는지. false 면 사용자가 내용을 고치거나 다시 로그인해야 한다.
 */
export type ChatErrorCode =
  | 'UNAUTHENTICATED' // 인증 정보 없음·위조·로그아웃된 토큰·이용 불가 계정 (재시도 X)
  | 'AUTH_EXPIRED' // Access Token 만료 → refresh 1회 후 재연결 (그 뒤 재시도 O)
  | 'NOT_FOUND' // 방이 없거나 참여자가 아님 (존재 여부를 구분하지 않음, 재시도 X)
  | 'VALIDATION' // 입력값 형식 오류 (재시도 X)
  | 'MESSAGE_TOO_LONG' // 메시지 길이 초과 (재시도 X) — STEP 14
  | 'MESSAGE_CONFLICT' // 같은 clientMessageId 에 다른 내용·다른 방 (재시도 X) — STEP 14
  | 'RATE_LIMITED' // 이벤트·전송 빈도 제한 (잠시 뒤 재시도 O)
  | 'ROOM_CLOSED' // 거절·취소된 거래 → 읽기 전용 (재시도 X)
  | 'DATABASE_ERROR' // 저장 실패 — 저장되지 않았음이 확실 (재시도 O) — STEP 14
  | 'ATTACHMENT_INVALID' // 첨부 이미지가 없거나·내 것이 아니거나·검증 전·다른 방용·이미 보낸 파일 (재시도 X) — STEP 16
  | 'INTERNAL'; // 그 밖의 서버 오류 (재시도 O)

export const RETRYABLE: Record<ChatErrorCode, boolean> = {
  UNAUTHENTICATED: false,
  AUTH_EXPIRED: true,
  NOT_FOUND: false,
  VALIDATION: false,
  MESSAGE_TOO_LONG: false,
  MESSAGE_CONFLICT: false,
  RATE_LIMITED: true,
  ROOM_CLOSED: false,
  DATABASE_ERROR: true,
  ATTACHMENT_INVALID: false,
  INTERNAL: true,
};

export type ChatAckError = {
  ok: false;
  code: ChatErrorCode;
  message: string;
  retryable: boolean;
};
export type ChatAck<T> = { ok: true; data: T } | ChatAckError;

/** 서비스가 소켓 오류 코드를 정확히 지정할 때 던진다 (Gateway 가 ack 로 바꾼다) */
export class ChatError extends Error {
  constructor(
    readonly code: ChatErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/* ── 클라이언트 → 서버 ── */
export interface RoomPayload {
  roomId: number;
}
export interface SendMessagePayload {
  roomId: number;
  /** IMAGE 메시지는 빈 문자열 가능 (사진 설명) */
  content: string;
  clientMessageId: string;
  /** STEP 16 — POST /uploads/{id}/complete 로 검증된 채팅 이미지 ID (purpose=CHAT, 같은 방) */
  attachmentId?: string;
}
export interface ReadPayload {
  roomId: number;
  lastReadMessageId: number;
}

/* ── 서버 → 클라이언트 ── */
export interface ChatJoinedEvent {
  roomId: number;
  lastMessageId: number | null;
  counterpartOnline: boolean;
  counterpartLastReadMessageId: number | null;
  /** 상대가 오프라인이면 마지막 접속 종료 시각 — STEP 14 */
  counterpartLastSeenAt: string | null;
}
export interface ChatUpdatedEvent {
  room: ChatRoomSummaryResponse;
  unreadTotal: number;
}
export type MessageNewEvent = ChatMessageResponse;
export interface MessageReadEvent {
  roomId: number;
  memberId: number;
  lastReadMessageId: number;
}
export interface TypingUpdatedEvent {
  roomId: number;
  memberId: number;
  typing: boolean;
}
export interface PresenceUpdatedEvent {
  memberId: number;
  online: boolean;
  /** 마지막으로 접속이 끊긴 시각 (오프라인일 때만, KST ISO) — STEP 14 */
  lastSeenAt?: string | null;
}
/** STEP 15 — Outbox 로 발행된 이벤트의 공통 메타 (중복·순서 처리용) */
export interface PaymentEventMeta {
  /** 이벤트 ID — 같은 이벤트가 두 번 와도 한 번만 처리 */
  eventId?: string | null;
  /** 거래별 증가 버전 (상태 이력 id) — 이미 본 버전 이하면 무시 */
  version?: number | null;
  /** 이벤트 시점 예약 상태 */
  status?: string | null;
  /** 발생 시각 (ISO) */
  occurredAt?: string | null;
}
export interface TradeUpdatedEvent extends PaymentEventMeta {
  bookingId: number;
  roomId: number | null;
  event: string;
}
export interface WalletUpdatedEvent extends PaymentEventMeta {
  reason: string;
  /** 관련 예약 (있을 때) — 잔액은 보내지 않는다. 클라이언트가 GET /wallet/me 로 다시 조회 */
  bookingId?: number | null;
}
export interface ChatErrorEvent {
  code: ChatErrorCode;
  message: string;
}

/** socket.data — 서버만 쓴다 (클라이언트가 보낸 ID 는 쓰지 않음) */
export interface SocketData {
  memberId: number;
  jti: string;
  /** Access Token 만료 (초) */
  exp: number;
  lastTypingAt: number;
  /** 연결 식별 로그용 (Correlation ID 접두어) — STEP 14 */
  connId: string;
  /** 이 연결이 보낸 이벤트 수 (Correlation ID 일련번호) */
  seq: number;
  /** 연결별 이벤트 빈도 제한 창 */
  evWindowStart: number;
  evCount: number;
}

/** 서버 → 클라이언트 이벤트 맵 (Server<…> 제네릭으로 emit 타입 검사) */
export interface ServerToClientEvents {
  'chat:joined': (e: ChatJoinedEvent) => void;
  'chat:updated': (e: ChatUpdatedEvent) => void;
  'message:new': (e: MessageNewEvent) => void;
  'message:read': (e: MessageReadEvent) => void;
  'typing:updated': (e: TypingUpdatedEvent) => void;
  'presence:updated': (e: PresenceUpdatedEvent) => void;
  'trade:updated': (e: TradeUpdatedEvent) => void;
  'wallet:updated': (e: WalletUpdatedEvent) => void;
  'chat:error': (e: ChatErrorEvent) => void;
}

/** 클라이언트 → 서버 이벤트 맵 (ack 콜백 포함) */
export interface ClientToServerEvents {
  'chat:join': (
    p: RoomPayload,
    ack: (r: ChatAck<ChatJoinedEvent>) => void,
  ) => void;
  'chat:leave': (
    p: RoomPayload,
    ack: (r: ChatAck<{ roomId: number }>) => void,
  ) => void;
  'message:send': (
    p: SendMessagePayload,
    ack: (r: ChatAck<{ message: MessageNewEvent; duplicate: boolean }>) => void,
  ) => void;
  'message:read': (
    p: ReadPayload,
    ack: (
      r: ChatAck<{ lastReadMessageId: number | null; unreadTotal: number }>,
    ) => void,
  ) => void;
  'typing:start': (p: RoomPayload) => void;
  'typing:stop': (p: RoomPayload) => void;
}
