import { apiFetch, type ApiResponse } from "./client";
import type { ChatMessagePage, ChatRoomDetail, ChatRoomFilter, ChatRoomSummary } from "@/lib/chat/types";

/**
 * 채팅 REST API (/api/chat) — 초기 조회·이전 메시지·재연결 복구·읽음
 * 메시지 전송은 소켓(message:send) 한 경로로만 한다.
 */
const get = <T,>(path: string) => apiFetch<ApiResponse<T>>(path).then((r) => r.data);

export const chatApi = {
  rooms: (filter: ChatRoomFilter = "all", q = "") => {
    const params = new URLSearchParams({ filter });
    if (q.trim()) params.set("q", q.trim());
    return get<ChatRoomSummary[]>(`/chat/rooms?${params}`);
  },
  room: (roomId: number) => get<ChatRoomDetail>(`/chat/rooms/${roomId}`),
  byBooking: (bookingId: number) => get<ChatRoomDetail>(`/chat/rooms/by-booking/${bookingId}`),
  messages: (roomId: number, opts: { before?: number; after?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (opts.before !== undefined) params.set("before", String(opts.before));
    if (opts.after !== undefined) params.set("after", String(opts.after));
    if (opts.limit !== undefined) params.set("limit", String(opts.limit));
    return get<ChatMessagePage>(`/chat/rooms/${roomId}/messages?${params}`);
  },
  unreadCount: () => get<{ unreadTotal: number }>(`/chat/unread-count`).then((d) => d.unreadTotal),
};
