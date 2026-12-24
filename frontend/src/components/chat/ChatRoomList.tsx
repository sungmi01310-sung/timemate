"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Avatar, EmptyState, ErrorState, SearchInput, Skeleton, Tabs } from "@/components/common";
import { BOOKING_STATUS_META, displayStatus } from "@/lib/booking/policy";
import { ROOM_FILTERS } from "@/lib/chat/policy";
import { roomListTime } from "@/lib/chat/format";
import type { ChatRoomFilter, ChatRoomSummary } from "@/lib/chat/types";
import { useNow } from "@/lib/useNow";
import { cx } from "@/lib/format";
import { loadRooms, useChatStore } from "@/store/chatStore";

/** 채팅방 목록 — 필터(전체·안 읽음·진행 중) + 검색(상대 닉네임·재능 제목) */
export function ChatRoomList({ activeRoomId, className }: { activeRoomId: number | null; className?: string }) {
  const rooms = useChatStore((s) => s.rooms);
  const status = useChatStore((s) => s.roomsStatus);
  const { filter, q: appliedQ } = useChatStore((s) => s.roomsQuery);
  const [q, setQ] = useState(appliedQ);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const { filter: f, q: query } = useChatStore.getState().roomsQuery;
    void loadRooms(f, query);
  }, []);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const search = (value: string) => {
    setQ(value);
    if (timer.current) clearTimeout(timer.current);
    // 입력이 멈추고 0.3초 뒤에 검색 (타이핑마다 요청하지 않음)
    timer.current = setTimeout(() => void loadRooms(filter, value.trim()), 300);
  };

  return (
    <section aria-label="채팅방 목록" className={cx("flex min-h-0 flex-col bg-surface", className)}>
      <div className="flex flex-col gap-3 border-b border-divider px-4 pt-5 pb-4">
        <div className="flex items-end justify-between gap-2">
          <h1 className="text-[1.5rem] leading-tight font-bold tracking-tight">채팅</h1>
          <span className="text-caption text-fg-muted">거래별 1:1 대화</span>
        </div>
        <SearchInput value={q} onValueChange={search} onSearch={(v) => void loadRooms(filter, v)} placeholder="닉네임·재능 검색" aria-label="채팅방 검색" />
        <Tabs<ChatRoomFilter>
          variant="pill"
          ariaLabel="채팅방 필터"
          items={ROOM_FILTERS.map((f) => ({ value: f.value, label: f.label }))}
          value={filter}
          onChange={(f) => void loadRooms(f, q.trim())}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {status === "loading" || status === "idle" ? (
          <ul aria-busy="true" aria-label="채팅방을 불러오는 중" className="flex flex-col gap-1 p-2">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex items-center gap-3 p-2">
                <Skeleton className="size-11 rounded-full" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-3/4" />
                </div>
              </li>
            ))}
          </ul>
        ) : status === "error" ? (
          <ErrorState title="채팅방을 불러오지 못했어요" onRetry={() => void loadRooms(filter, q.trim())} />
        ) : rooms.length === 0 ? (
          <EmptyState
            icon={<MessageCircle size={28} />}
            title={appliedQ || filter !== "all" ? "조건에 맞는 채팅방이 없어요" : "아직 채팅방이 없어요"}
            description={appliedQ || filter !== "all" ? undefined : "재능을 신청하거나 신청을 받으면 거래 채팅방이 만들어져요."}
          />
        ) : (
          <ul className="flex flex-col p-2">
            {rooms.map((room) => (
              <li key={room.id}>
                <ChatRoomItem room={room} active={room.id === activeRoomId} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** 거래 상태 점 색 — BOOKING_STATUS_META 의 tone 과 같은 의미 (상태명 텍스트와 함께 표시) */
const STATUS_DOT: Record<string, string> = {
  neutral: "bg-gray-400",
  info: "bg-sub",
  navy: "bg-point",
  accent: "bg-success",
  warning: "bg-warning",
  error: "bg-error",
};

function ChatRoomItem({ room, active }: { room: ChatRoomSummary; active: boolean }) {
  const now = useNow();
  const meta = BOOKING_STATUS_META[displayStatus(room.booking, now)];
  const last = room.lastMessage;
  const preview = last ? (last.type === "SYSTEM" ? `[거래] ${last.content}` : last.type === "IMAGE" ? `[사진]${last.content ? ` ${last.content}` : ""}` : last.content) : "대화를 시작해 보세요.";

  return (
    <Link
      href={`/chat/${room.id}`}
      aria-current={active ? "page" : undefined}
      className={cx(
        "relative flex items-center gap-3 rounded-md p-2.5 transition-colors",
        active ? "bg-point-soft before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-full before:bg-point" : "hover:bg-surface-hover",
      )}
    >
      <span className="relative shrink-0">
        <Avatar name={room.counterpart.nickname} src={room.counterpart.profileImageUrl ?? undefined} size={44} />
        {room.counterpartOnline && (
          <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-surface bg-success" aria-label="접속 중" role="img" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1.5">
          <strong className="truncate">{room.counterpart.nickname}</strong>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-fg-secondary">
            <span className={cx("size-1.5 rounded-full", STATUS_DOT[meta.tone] ?? "bg-gray-400")} aria-hidden />
            {meta.label}
          </span>
          {last && (
            <time dateTime={last.createdAt} className="ml-auto shrink-0 text-caption text-fg-muted">
              {roomListTime(last.createdAt, now)}
            </time>
          )}
        </span>
        <span className="truncate text-caption text-fg-muted">{room.booking.talentTitle}</span>
        <span className="flex items-center gap-2">
          <span className={cx("truncate text-body-sm", room.unreadCount > 0 ? "font-semibold text-fg" : "text-fg-secondary")}>{preview}</span>
          {room.unreadCount > 0 && (
            <span className="ml-auto min-w-5 shrink-0 rounded-full bg-point px-1.5 text-center text-[11px] leading-5 font-bold text-white" aria-label={`안 읽은 메시지 ${room.unreadCount}개`}>
              {room.unreadCount > 99 ? "99+" : room.unreadCount}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
