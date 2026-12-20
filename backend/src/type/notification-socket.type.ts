import type { NotificationResponse } from '../domain/response/notification.response.js';

/** 알림 Socket.IO 이벤트 (기존 채팅 소켓 연결의 user:{memberId} 방) — docs/socket-events.md */
export interface NotificationServerToClientEvents {
  'notification:new': (e: { notification: NotificationResponse; unreadCount: number }) => void;
  'notification:read': (e: { id: number; unreadCount: number }) => void;
  'notification:read-all': (e: { unreadCount: number }) => void;
  'notification:deleted': (e: { id: number; unreadCount: number }) => void;
  'notification:unread-count': (e: { unreadCount: number }) => void;
}
