"use client";

import { create } from "zustand";
import { notificationApi, type ServerNotification } from "@/lib/api/notifications";

/**
 * 알림 상태 (STEP 11) — 서버(MySQL)가 원본. 브라우저에 저장하지 않는다.
 *
 * - unreadCount: 헤더 배지. REST 로 받고, 소켓 이벤트(notification:*)가 오면 그 값으로 바꾼다.
 * - recent: 헤더 드롭다운에 보여 줄 최근 알림 몇 개 (열 때마다 REST 로 다시 받음)
 * - version: 알림이 새로 오거나 바뀔 때마다 증가 → 알림 센터 화면이 REST 로 다시 조회
 * - 소켓이 끊겼다가 다시 연결되면 NotificationConnection 이 sync() 로 놓친 알림 수를 맞춘다.
 *
 * 읽음·삭제는 서버 응답을 받은 뒤에만 화면을 바꾼다 (실패하면 그대로 두고 오류를 알린다).
 */
export const DROPDOWN_SIZE = 6;

interface NotificationState {
  unreadCount: number;
  recent: ServerNotification[];
  recentStatus: "idle" | "loading" | "ready" | "error";
  version: number;
  sync: () => Promise<void>;
  loadRecent: () => Promise<void>;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<number>;
  remove: (id: number) => Promise<void>;
  /** 소켓 이벤트 반영 */
  received: (n: ServerNotification, unreadCount: number) => void;
  changed: (unreadCount: number, patch?: (items: ServerNotification[]) => ServerNotification[]) => void;
  reset: () => void;
}

export const useNotificationStore = create<NotificationState>()((set, get) => ({
  unreadCount: 0,
  recent: [],
  recentStatus: "idle",
  version: 0,

  sync: async () => {
    const { unreadCount } = await notificationApi.unreadCount();
    set((s) => ({ unreadCount, version: s.version + 1 }));
    if (get().recentStatus !== "idle") void get().loadRecent();
  },

  loadRecent: async () => {
    set((s) => ({ recentStatus: s.recent.length ? s.recentStatus : "loading" }));
    try {
      const page = await notificationApi.list("ALL", 1, DROPDOWN_SIZE);
      set({ recent: page.items, unreadCount: page.unreadCount, recentStatus: "ready" });
    } catch {
      set({ recentStatus: "error" });
    }
  },

  markRead: async (id) => {
    const r = await notificationApi.read(id);
    set((s) => ({
      unreadCount: r.unreadCount,
      recent: s.recent.map((n) => (n.id === id ? { ...n, read: true, readAt: r.readAt } : n)),
      version: s.version + 1,
    }));
  },

  markAllRead: async () => {
    const r = await notificationApi.readAll();
    set((s) => ({ unreadCount: r.unreadCount, recent: s.recent.map((n) => ({ ...n, read: true })), version: s.version + 1 }));
    return r.updated;
  },

  remove: async (id) => {
    const r = await notificationApi.remove(id);
    set((s) => ({ unreadCount: r.unreadCount, recent: s.recent.filter((n) => n.id !== id), version: s.version + 1 }));
  },

  received: (n, unreadCount) =>
    set((s) => ({
      unreadCount,
      recent: s.recent.some((x) => x.id === n.id) ? s.recent : [n, ...s.recent].slice(0, DROPDOWN_SIZE),
      version: s.version + 1,
    })),

  changed: (unreadCount, patch) => set((s) => ({ unreadCount, recent: patch ? patch(s.recent) : s.recent, version: s.version + 1 })),

  reset: () => set({ unreadCount: 0, recent: [], recentStatus: "idle", version: 0 }),
}));

export const useUnreadCount = () => useNotificationStore((s) => s.unreadCount);
