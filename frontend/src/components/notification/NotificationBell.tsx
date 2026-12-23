"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { Button, Skeleton } from "@/components/common";
import { NotificationItem } from "@/components/domain";
import { toAppNotification } from "@/lib/api/notifications";
import { ApiError } from "@/lib/api/client";
import { cx } from "@/lib/format";
import { useNotificationStore, useUnreadCount } from "@/store/notificationStore";
import { toast } from "@/store/toastStore";

/**
 * 헤더 알림 드롭다운 (STEP 11)
 * 열 때마다 서버에서 최근 알림을 다시 받는다. 새 알림은 소켓으로 들어와 목록 맨 위에 붙는다.
 * 읽음·모두 읽음은 서버 응답 후에만 반영한다.
 */
export function NotificationBell({ className }: { className?: string }) {
  const unread = useUnreadCount();
  const recent = useNotificationStore((s) => s.recent);
  const status = useNotificationStore((s) => s.recentStatus);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    void useNotificationStore.getState().loadRecent();
    const onDown = (e: MouseEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : "처리하지 못했어요. 잠시 후 다시 시도해 주세요.");

  const readAll = async () => {
    setBusy(true);
    try {
      await useNotificationStore.getState().markAllRead();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onRead = (id: string) => {
    setOpen(false);
    const n = recent.find((x) => String(x.id) === id);
    if (n && !n.read) void useNotificationStore.getState().markRead(n.id).catch(fail);
  };

  return (
    <div ref={rootRef} className={cx("relative", className)}>
      <button
        type="button"
        aria-label={`알림, 읽지 않음 ${unread}개`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="relative flex size-10 items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-gray-100 hover:text-fg"
      >
        <Bell size={20} />
        {unread > 0 && (
          <span className="absolute top-1 right-0.5 min-w-[18px] rounded-full border-2 border-white bg-error px-1 text-center text-[10px] leading-[14px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="최근 알림"
          className="fixed inset-x-3 top-[calc(var(--header-h)+8px)] z-50 overflow-hidden rounded-2xl border border-divider bg-surface text-fg shadow-[0_16px_48px_rgb(23_25_29/0.14)] sm:absolute sm:inset-x-auto sm:top-[calc(100%+8px)] sm:right-0 sm:w-[380px]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3">
            <div>
              <strong className="text-body-md">알림</strong>
              <span className="ml-2 rounded-full bg-point-soft px-2 py-0.5 text-caption font-semibold text-point-strong">읽지 않음 {unread}개</span>
            </div>
            <Button size="sm" variant="ghost" onClick={readAll} disabled={unread === 0 || busy}>
              모두 읽음
            </Button>
          </div>

          <div className="max-h-[min(420px,60vh)] overflow-y-auto p-1.5">
            {status === "loading" && recent.length === 0 ? (
              <div className="flex flex-col gap-2 p-2" aria-busy="true" aria-label="알림 불러오는 중">
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="flex gap-3">
                    <Skeleton className="size-10 rounded-full" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-2/3" />
                      <Skeleton className="h-3.5 w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : status === "error" && recent.length === 0 ? (
              <div role="alert" className="flex flex-col items-center gap-2 px-4 py-8 text-center text-body-sm text-fg-muted">
                알림을 불러오지 못했어요.
                <Button size="sm" variant="outline" onClick={() => void useNotificationStore.getState().loadRecent()}>
                  다시 시도
                </Button>
              </div>
            ) : recent.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <span className="flex size-12 items-center justify-center rounded-full bg-gray-100 text-gray-500">
                  <BellOff size={22} aria-hidden />
                </span>
                <p className="text-body-md font-semibold">아직 새로운 알림이 없어요.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {recent.map((n) => (
                  <NotificationItem key={n.id} item={toAppNotification(n)} onRead={onRead} />
                ))}
              </div>
            )}
          </div>

          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-divider px-4 py-3 text-center text-body-sm font-semibold text-secondary hover:bg-gray-50"
          >
            알림 전체 보기
          </Link>
        </div>
      )}
    </div>
  );
}
