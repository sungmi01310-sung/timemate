/**
 * 알림 API — NestJS NotificationController 와 연동 (STEP 11)
 *
 *   GET    /api/notifications?filter=&page=&pageSize=   내 알림 목록 (최신순)
 *   GET    /api/notifications/unread-count               읽지 않은 수
 *   PATCH  /api/notifications/:id/read                   읽음
 *   PATCH  /api/notifications/read-all                   모두 읽음
 *   DELETE /api/notifications/:id                        삭제(숨김)
 *   GET    /api/members/me/notification-preferences      수신 설정
 *   PATCH  /api/members/me/notification-preferences
 *
 * 알림은 서버(MySQL)가 원본. 회원은 로그인 쿠키로 서버가 판단한다 (회원 ID 를 보내지 않음).
 */
import { apiFetch, type ApiResponse } from "./client";
import type { AppNotification, NotificationType } from "@/types";

export type NotificationCategory = "BOOKING" | "COIN" | "CHAT" | "COMMUNITY" | "CHALLENGE" | "SYSTEM";
export type NotificationFilter = "ALL" | "UNREAD" | NotificationCategory;

export interface ServerNotification {
  id: number;
  category: NotificationCategory;
  type: string;
  title: string;
  content: string;
  referenceType: string | null;
  referenceId: number | null;
  linkUrl: string | null;
  actor: { id: number; nickname: string; profileImageUrl: string | null } | null;
  read: boolean;
  readAt: string | null;
  /** KST ISO (+09:00) */
  createdAt: string;
}

export interface NotificationPage {
  items: ServerNotification[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  unreadCount: number;
}

export interface NotificationPreferences {
  booking: boolean;
  coin: boolean;
  chat: boolean;
  community: boolean;
  challenge: boolean;
  reminder: boolean;
  /** 계정 보안 — 항상 true (끌 수 없음) */
  security: boolean;
}
export type NotificationPreferenceKey = Exclude<keyof NotificationPreferences, "security">;

export const NOTIFICATION_FILTERS: { value: NotificationFilter; label: string }[] = [
  { value: "ALL", label: "전체" },
  { value: "UNREAD", label: "읽지 않음" },
  { value: "BOOKING", label: "재능 및 예약" },
  { value: "COIN", label: "Time Coin" },
  { value: "CHAT", label: "채팅" },
  { value: "COMMUNITY", label: "커뮤니티" },
  { value: "CHALLENGE", label: "챌린지" },
  { value: "SYSTEM", label: "시스템" },
];

const unwrap = <T,>(r: ApiResponse<T>) => r.data;

export const notificationApi = {
  list: (filter: NotificationFilter = "ALL", page = 1, pageSize = 20) =>
    apiFetch<ApiResponse<NotificationPage>>(`/notifications?filter=${filter}&page=${page}&pageSize=${pageSize}`).then(unwrap),
  unreadCount: () => apiFetch<ApiResponse<{ unreadCount: number }>>("/notifications/unread-count").then(unwrap),
  read: (id: number) => apiFetch<ApiResponse<{ id: number; readAt: string; unreadCount: number }>>(`/notifications/${id}/read`, { method: "PATCH" }).then(unwrap),
  readAll: () => apiFetch<ApiResponse<{ updated: number; unreadCount: number }>>("/notifications/read-all", { method: "PATCH" }).then(unwrap),
  remove: (id: number) => apiFetch<ApiResponse<{ id: number; unreadCount: number }>>(`/notifications/${id}`, { method: "DELETE" }).then(unwrap),
  preferences: () => apiFetch<ApiResponse<NotificationPreferences>>("/members/me/notification-preferences").then(unwrap),
  updatePreferences: (input: Partial<Record<NotificationPreferenceKey, boolean>>) =>
    apiFetch<ApiResponse<NotificationPreferences>>("/members/me/notification-preferences", { method: "PATCH", body: JSON.stringify(input) }).then(unwrap),
};

/** 서버 알림 종류 → 화면 아이콘 종류 */
function iconTypeOf(n: ServerNotification): NotificationType {
  switch (n.type) {
    case "BOOKING_REQUESTED":
      return "trade_request";
    case "BOOKING_ACCEPTED":
      return "trade_accepted";
    case "BOOKING_REJECTED":
    case "TRADE_CANCELLED":
    case "TRADE_DISPUTED":
      return "trade_rejected";
    case "TRADE_CONFIRMED":
      return "booking_confirmed";
    case "REMINDER_24H":
    case "REMINDER_1H":
      return "reminder";
    case "TRADE_COMPLETION_REQUESTED":
    case "TRADE_COMPLETED":
      return "trade_completed";
    default:
      break;
  }
  switch (n.category) {
    case "COIN":
      return "coin";
    case "CHAT":
      return "chat";
    case "COMMUNITY":
      return n.referenceType === "GROUP" ? "group" : "community";
    case "CHALLENGE":
      return "challenge";
    case "SYSTEM":
      return "system";
    default:
      return "booking_changed";
  }
}

/** 화면 공통 알림 모양(AppNotification)으로 바꾼다 — 이동 경로는 서비스 내부 경로만 허용 */
export function toAppNotification(n: ServerNotification): AppNotification {
  const href = n.linkUrl && n.linkUrl.startsWith("/") && !n.linkUrl.startsWith("//") ? n.linkUrl : "/notifications";
  return { id: String(n.id), type: iconTypeOf(n), title: n.title, body: n.content, href, read: n.read, createdAt: n.createdAt };
}
