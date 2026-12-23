"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { RelativeTime } from "@/components/common";
import { cx } from "@/lib/format";
import type { AppNotification, NotificationType } from "@/types";
import { NOTIFICATION_ICON } from "./meta";

export interface NotificationItemProps {
  item: AppNotification;
  /** 클릭 시 읽음 처리 */
  onRead?: (id: string) => void;
  /** 넘기면 삭제 버튼 표시 */
  onRemove?: (id: string) => void;
}

/** 종류별 아이콘 색 — 아이콘 모양과 제목으로도 구분되므로 색만으로 구분하지 않는다 (헤더 드롭다운·알림 센터 공용) */
const TONE: Record<NotificationType, string> = {
  trade_request: "bg-point-soft text-point-strong",
  trade_accepted: "bg-point-soft text-point-strong",
  booking_confirmed: "bg-point text-white",
  booking_changed: "bg-sub-soft text-sub-strong",
  trade_completed: "bg-success-soft text-success",
  trade_rejected: "bg-gray-100 text-fg-secondary",
  coin: "bg-[linear-gradient(135deg,#3867ed,#5aa6f0)] text-white",
  chat: "bg-sub-soft text-sub-strong",
  community: "bg-[#f3edff] text-[#6b46c1]",
  follow: "bg-[#f3edff] text-[#6b46c1]",
  group: "bg-sky-tint text-point-strong",
  challenge: "bg-warning-soft text-warning",
  reminder: "bg-warning-soft text-warning",
  system: "bg-gray-100 text-fg-secondary",
};

/** 알림 한 줄. 클릭 → 읽음 처리 → 관련 페이지로 이동 */
export function NotificationItem({ item, onRead, onRemove }: NotificationItemProps) {
  const Icon = NOTIFICATION_ICON[item.type];
  return (
    <div className={cx("group relative flex rounded-md transition-colors", item.read ? "hover:bg-gray-50" : "bg-point-soft/60 hover:bg-point-soft")}>
      <Link href={item.href} onClick={() => onRead?.(item.id)} className="flex min-w-0 flex-1 gap-3 rounded-[inherit] py-3.5 pr-11 pl-3.5">
        <span className={cx("flex size-10 shrink-0 items-center justify-center rounded-full", TONE[item.type])}>
          <Icon size={18} aria-hidden />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <strong className={cx("text-body-md", item.read ? "font-medium text-fg-secondary" : "font-bold")}>{item.title}</strong>
          <span className="text-body-sm text-fg-secondary">{item.body}</span>
          <RelativeTime iso={item.createdAt} className="text-caption font-normal text-fg-muted" />
        </span>
        {!item.read && <span className="absolute top-[18px] right-[18px] size-2 rounded-full bg-point" aria-label="읽지 않음" />}
      </Link>
      {onRemove && (
        <button
          type="button"
          aria-label="알림 삭제"
          onClick={() => onRemove(item.id)}
          className="absolute right-2 bottom-2.5 flex size-[30px] items-center justify-center rounded-full text-fg-muted opacity-0 transition hover:bg-gray-200 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
