/**
 * 채팅 타입 — 서버(backend/src/type/chat.type.ts, domain/response/chat.response.ts)와 같은 모양
 * 이벤트 명세: docs/socket-events.md
 */
import type { BookingStatus } from "@/lib/booking/policy";

export type ChatMessageType = "TEXT" | "SYSTEM";

export interface ChatMessage {
  id: number;
  roomId: number;
  type: ChatMessageType;
  /** SYSTEM 이면 null */
  senderId: number | null;
  content: string;
  /** 내가 보낸 메시지에만 채워진다 */
  clientMessageId: string | null;
  systemPayload: { bookingId?: number; from?: BookingStatus | null; to?: BookingStatus; reason?: string | null } | null;
  createdAt: string;
}

export interface ChatMemberBrief {
  id: number;
  nickname: string;
  profileImageUrl: string | null;
}

export interface ChatBookingBrief {
  id: number;
  status: BookingStatus;
  talentTitle: string;
  startAt: string;
  endAt: string;
  requiredTimeCoin: number;
  meetingType: "ONLINE" | "OFFLINE" | "BOTH";
}

export interface ChatRoomSummary {
  id: number;
  bookingId: number;
  myRole: "REQUESTER" | "PROVIDER";
  counterpart: ChatMemberBrief;
  booking: ChatBookingBrief;
  lastMessage: ChatMessage | null;
  unreadCount: number;
  lastReadMessageId: number | null;
  counterpartOnline: boolean;
  readOnly: boolean;
}

export interface ChatRoomDetail extends ChatRoomSummary {
  counterpartLastReadMessageId: number | null;
}

export interface ChatMessagePage {
  items: ChatMessage[];
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
}

export type ChatRoomFilter = "all" | "unread" | "active";

/* ── Socket.IO 이벤트 ── */
export type ChatErrorCode = "UNAUTHENTICATED" | "AUTH_EXPIRED" | "NOT_FOUND" | "VALIDATION" | "RATE_LIMITED" | "ROOM_CLOSED" | "INTERNAL" | "TIMEOUT" | "OFFLINE";

export type ChatAck<T> = { ok: true; data: T } | { ok: false; code: ChatErrorCode; message: string };

export interface ChatJoinedEvent {
  roomId: number;
  lastMessageId: number | null;
  counterpartOnline: boolean;
  counterpartLastReadMessageId: number | null;
}

export interface ServerToClientEvents {
  "chat:joined": (e: ChatJoinedEvent) => void;
  "chat:updated": (e: { room: ChatRoomSummary; unreadTotal: number }) => void;
  "message:new": (e: ChatMessage) => void;
  "message:read": (e: { roomId: number; memberId: number; lastReadMessageId: number }) => void;
  "typing:updated": (e: { roomId: number; memberId: number; typing: boolean }) => void;
  "presence:updated": (e: { memberId: number; online: boolean }) => void;
  "trade:updated": (e: { bookingId: number; roomId: number | null; event: string }) => void;
  "wallet:updated": (e: { reason: string }) => void;
  "chat:error": (e: { code: ChatErrorCode; message: string }) => void;
}

export interface ClientToServerEvents {
  "chat:join": (p: { roomId: number }, ack: (r: ChatAck<ChatJoinedEvent>) => void) => void;
  "chat:leave": (p: { roomId: number }, ack: (r: ChatAck<{ roomId: number }>) => void) => void;
  "message:send": (
    p: { roomId: number; content: string; clientMessageId: string },
    ack: (r: ChatAck<{ message: ChatMessage; duplicate: boolean }>) => void,
  ) => void;
  "message:read": (p: { roomId: number; lastReadMessageId: number }, ack: (r: ChatAck<{ lastReadMessageId: number | null; unreadTotal: number }>) => void) => void;
  "typing:start": (p: { roomId: number }) => void;
  "typing:stop": (p: { roomId: number }) => void;
}

/** 화면용 메시지 — 서버 저장 전(전송 중·실패)에는 id 가 없다 */
export type SendState = "sending" | "sent" | "failed";

export interface UiMessage extends Omit<ChatMessage, "id"> {
  id: number | null;
  /** React key — 저장 전에는 clientMessageId */
  key: string;
  sendState: SendState;
  error?: string;
}
