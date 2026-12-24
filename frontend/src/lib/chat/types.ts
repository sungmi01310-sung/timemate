/**
 * 채팅 타입 — 서버(backend/src/type/chat.type.ts, domain/response/chat.response.ts)와 같은 모양
 * 이벤트 명세: docs/socket-events.md
 */
import type { BookingStatus } from "@/lib/booking/policy";

export type ChatMessageType = "TEXT" | "IMAGE" | "SYSTEM";

/** 채팅 이미지 (STEP 16) — 비공개 파일. 보여 줄 때마다 GET /uploads/{id} 로 짧게 유효한 주소를 받는다 */
export interface ChatAttachment {
  id: string;
  width: number | null;
  height: number | null;
}

export interface ChatMessage {
  id: number;
  roomId: number;
  type: ChatMessageType;
  /** SYSTEM 이면 null */
  senderId: number | null;
  content: string;
  /** 내가 보낸 메시지에만 채워진다 */
  clientMessageId: string | null;
  /** IMAGE 일 때만 */
  attachment?: ChatAttachment | null;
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
  /** 상대가 오프라인이면 마지막 접속 종료 시각 (STEP 14) */
  counterpartLastSeenAt: string | null;
}

export interface ChatMessagePage {
  items: ChatMessage[];
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
}

export type ChatRoomFilter = "all" | "unread" | "active";

/* ── Socket.IO 이벤트 ── */
/** 서버 코드 (backend/src/type/chat.type.ts) + 프론트 전용 TIMEOUT(ack 시간 초과)·OFFLINE(연결 없음) */
export type ChatErrorCode =
  | "UNAUTHENTICATED"
  | "AUTH_EXPIRED"
  | "NOT_FOUND"
  | "VALIDATION"
  | "MESSAGE_TOO_LONG"
  | "MESSAGE_CONFLICT"
  | "ATTACHMENT_INVALID"
  | "RATE_LIMITED"
  | "ROOM_CLOSED"
  | "DATABASE_ERROR"
  | "INTERNAL"
  | "TIMEOUT"
  | "OFFLINE";

/** retryable: 같은 clientMessageId 로 다시 보내도 되는지 (false 면 내용을 고치거나 다시 로그인해야 함) */
export type ChatAck<T> = { ok: true; data: T } | { ok: false; code: ChatErrorCode; message: string; retryable: boolean };

export interface ChatJoinedEvent {
  roomId: number;
  lastMessageId: number | null;
  counterpartOnline: boolean;
  counterpartLastReadMessageId: number | null;
  counterpartLastSeenAt: string | null;
}

/** STEP 15 결제 이벤트 메타 — 중복(eventId)·역순(version) 판단용 */
interface PaymentEventFields {
  eventId?: string | null;
  version?: number | null;
  status?: string | null;
  occurredAt?: string | null;
}

export interface ServerToClientEvents {
  "chat:joined": (e: ChatJoinedEvent) => void;
  "chat:updated": (e: { room: ChatRoomSummary; unreadTotal: number }) => void;
  "message:new": (e: ChatMessage) => void;
  "message:read": (e: { roomId: number; memberId: number; lastReadMessageId: number }) => void;
  "typing:updated": (e: { roomId: number; memberId: number; typing: boolean }) => void;
  "presence:updated": (e: { memberId: number; online: boolean; lastSeenAt?: string | null }) => void;
  "trade:updated": (e: { bookingId: number; roomId: number | null; event: string } & PaymentEventFields) => void;
  "wallet:updated": (e: { reason: string; bookingId?: number | null } & PaymentEventFields) => void;
  "chat:error": (e: { code: ChatErrorCode; message: string }) => void;
}

export interface ClientToServerEvents {
  "chat:join": (p: { roomId: number }, ack: (r: ChatAck<ChatJoinedEvent>) => void) => void;
  "chat:leave": (p: { roomId: number }, ack: (r: ChatAck<{ roomId: number }>) => void) => void;
  "message:send": (
    p: { roomId: number; content: string; clientMessageId: string; attachmentId?: string },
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
  /** 같은 clientMessageId 로 재전송해도 되는지 (false = 재전송 버튼 없음) */
  retryable?: boolean;
  /**
   * 결과 미확인 — ack 시간 초과·연결 끊김. 서버에 저장됐을 수도 있으므로 "실패"로 단정하지 않고,
   * 재연결되면 같은 clientMessageId 로 자동 재전송한다 (이미 저장됐으면 서버가 기존 메시지를 돌려줌)
   */
  uncertain?: boolean;
  /** 전송 전 내 화면에서만 쓰는 미리보기 (브라우저 object URL — 서버로 보내지 않음) */
  localPreviewUrl?: string;
}
