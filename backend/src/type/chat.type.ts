/**
 * Socket.IO 이벤트 타입 — 명세: docs/socket-events.md
 * 프론트(frontend/src/lib/chat/types.ts)에 같은 모양을 둔다.
 */
import type { ChatMessageResponse, ChatRoomSummaryResponse } from '../domain/response/chat.response.js';

/** ack 에러 코드 */
export type ChatErrorCode =
  | 'UNAUTHENTICATED' // 인증 정보 없음·위조·로그아웃된 토큰
  | 'AUTH_EXPIRED' // Access Token 만료 → 클라이언트가 refresh 후 재연결
  | 'NOT_FOUND' // 방이 없거나 참여자가 아님 (존재 여부를 구분하지 않음)
  | 'VALIDATION' // 입력값 오류
  | 'RATE_LIMITED' // 연속 전송 제한
  | 'ROOM_CLOSED' // 거절·취소된 거래 → 읽기 전용
  | 'INTERNAL';

export type ChatAck<T> = { ok: true; data: T } | { ok: false; code: ChatErrorCode; message: string };

/* ── 클라이언트 → 서버 ── */
export interface RoomPayload {
  roomId: number;
}
export interface SendMessagePayload {
  roomId: number;
  content: string;
  clientMessageId: string;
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
}
export interface TradeUpdatedEvent {
  bookingId: number;
  roomId: number | null;
  event: string;
}
export interface WalletUpdatedEvent {
  reason: string;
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
  'chat:join': (p: RoomPayload, ack: (r: ChatAck<ChatJoinedEvent>) => void) => void;
  'chat:leave': (p: RoomPayload, ack: (r: ChatAck<{ roomId: number }>) => void) => void;
  'message:send': (p: SendMessagePayload, ack: (r: ChatAck<{ message: MessageNewEvent; duplicate: boolean }>) => void) => void;
  'message:read': (p: ReadPayload, ack: (r: ChatAck<{ lastReadMessageId: number | null; unreadTotal: number }>) => void) => void;
  'typing:start': (p: RoomPayload) => void;
  'typing:stop': (p: RoomPayload) => void;
}
