"use client";

import { useEffect } from "react";
import type { Socket } from "socket.io-client";
import { getSocket } from "@/lib/socket";
import type { ServerNotification } from "@/lib/api/notifications";
import { useAuthStore } from "@/store/authStore";
import { useNotificationStore } from "@/store/notificationStore";

/**
 * 알림 실시간 수신 (STEP 11) — 채팅과 같은 Socket.IO 연결(싱글톤)을 그대로 쓴다. 연결·인증은 ChatConnection 이 한다.
 *
 * 서버는 로그인 회원 본인의 user:{memberId} 방에만 notification:* 이벤트를 보낸다.
 * 이벤트 값은 서버가 DB 저장 후 보낸 값이며, 재연결(connect)하면 REST 로 읽지 않은 수·목록을 다시 맞춘다.
 */
export function NotificationConnection() {
  const memberId = useAuthStore((s) => s.member?.id ?? null);
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    const store = useNotificationStore.getState();
    if (status !== "authenticated" || memberId === null) {
      if (status === "guest") store.reset();
      return;
    }
    void store.sync().catch(() => undefined);

    const s = getSocket() as unknown as Socket | null;
    if (!s) return;
    const onNew = (e: { notification: ServerNotification; unreadCount: number }) => useNotificationStore.getState().received(e.notification, e.unreadCount);
    const onRead = (e: { id: number; unreadCount: number }) =>
      useNotificationStore.getState().changed(e.unreadCount, (items) => items.map((n) => (n.id === e.id ? { ...n, read: true } : n)));
    const onReadAll = (e: { unreadCount: number }) =>
      useNotificationStore.getState().changed(e.unreadCount, (items) => items.map((n) => ({ ...n, read: true })));
    const onDeleted = (e: { id: number; unreadCount: number }) =>
      useNotificationStore.getState().changed(e.unreadCount, (items) => items.filter((n) => n.id !== e.id));
    const onCount = (e: { unreadCount: number }) => useNotificationStore.setState({ unreadCount: e.unreadCount });
    // 끊긴 동안 놓친 알림 → REST 로 다시 맞춤
    const onConnect = () => void useNotificationStore.getState().sync().catch(() => undefined);

    s.on("notification:new", onNew);
    s.on("notification:read", onRead);
    s.on("notification:read-all", onReadAll);
    s.on("notification:deleted", onDeleted);
    s.on("notification:unread-count", onCount);
    s.on("connect", onConnect);
    return () => {
      s.off("notification:new", onNew);
      s.off("notification:read", onRead);
      s.off("notification:read-all", onReadAll);
      s.off("notification:deleted", onDeleted);
      s.off("notification:unread-count", onCount);
      s.off("connect", onConnect);
    };
  }, [status, memberId]);

  return null;
}
