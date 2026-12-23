"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { Spinner } from "@/components/common";
import { GROUP_GAP_MS, NEAR_BOTTOM_PX } from "@/lib/chat/policy";
import type { ChatMemberBrief, UiMessage } from "@/lib/chat/types";
import { discardMessage, loadOlder, markRead, retryMessage, type RoomMessages } from "@/store/chatStore";
import { toast } from "@/store/toastStore";
import { ChatDateDivider, ChatMessageBubble, ChatSystemMessage } from "./ChatMessageItem";

const dayOf = (m: UiMessage) => m.createdAt.slice(0, 10);

/**
 * 메시지 목록
 * - 처음 열면 맨 아래로, 위로 스크롤하면 이전 메시지(before 커서)를 불러오고 보던 위치를 유지
 * - 맨 아래를 보고 있을 때만 새 메시지로 자동 스크롤. 위를 보고 있으면 "새 메시지" 버튼
 * - 맨 아래가 보이고 탭이 활성일 때만 읽음 처리
 */
export function ChatMessageList({
  roomId,
  memberId,
  counterpart,
  counterpartRead,
  room,
  typing,
}: {
  roomId: number;
  memberId: number;
  counterpart: ChatMemberBrief | null;
  counterpartRead: number | null;
  room: RoomMessages;
  typing: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const prev = useRef({ firstKey: "", lastKey: "", count: 0, height: 0 });
  const itemsRef = useRef(room.items);
  const atBottomRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const [seenId, setSeenId] = useState(0);
  const items = room.items;

  const lastSaved = (() => {
    for (let i = items.length - 1; i >= 0; i--) if (items[i].id !== null) return items[i].id ?? 0;
    return 0;
  })();

  // 목록이 바뀐 직후(그리기 전) 스크롤 위치 조정
  useLayoutEffect(() => {
    itemsRef.current = items;
    const el = scrollRef.current;
    if (!el) return;
    const first = items[0]?.key ?? "";
    const last = items[items.length - 1];
    const p = prev.current;
    if (p.count === 0 && items.length > 0) {
      el.scrollTop = el.scrollHeight; // 처음 열었을 때
    } else if (first !== p.firstKey && p.firstKey && items.length > p.count) {
      el.scrollTop += el.scrollHeight - p.height; // 위에 이전 메시지가 붙음 → 보던 위치 유지
    } else if (last && last.key !== p.lastKey) {
      const mineSending = last.senderId === memberId && last.sendState === "sending";
      if (atBottomRef.current || mineSending) el.scrollTop = el.scrollHeight;
    }
    prev.current = { firstKey: first, lastKey: last?.key ?? "", count: items.length, height: el.scrollHeight };
  }, [items, memberId]);

  // 입력 중 표시가 생기면 맨 아래를 보던 사람에게 보이도록
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (typing && el && atBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [typing]);

  // 읽음 처리: 맨 아래가 보이고, 탭이 보이는 상태일 때
  useEffect(() => {
    const tryRead = () => {
      if (atBottomRef.current && document.visibilityState === "visible") markRead(roomId);
    };
    tryRead();
    document.addEventListener("visibilitychange", tryRead);
    window.addEventListener("focus", tryRead);
    return () => {
      document.removeEventListener("visibilitychange", tryRead);
      window.removeEventListener("focus", tryRead);
    };
  }, [roomId, lastSaved, atBottom]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    atBottomRef.current = near;
    setAtBottom(near);
    if (near) {
      const list = itemsRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const id = list[i].id;
        if (id !== null) {
          setSeenId(id);
          break;
        }
      }
    }
    if (el.scrollTop < 80 && room.hasMoreBefore && !room.loadingOlder) {
      loadOlder(roomId).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "이전 메시지를 불러오지 못했어요."));
    }
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const unseen = atBottom ? 0 : items.filter((m) => m.id !== null && m.id > seenId && m.senderId !== memberId).length;

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="h-full overflow-y-auto overscroll-contain px-3 py-2 md:px-5"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="메시지"
      >
        {room.hasMoreBefore ? (
          <div className="flex justify-center py-3 text-fg-muted">{room.loadingOlder ? <Spinner size={18} label="이전 메시지를 불러오는 중" /> : <span className="text-caption">위로 스크롤하면 이전 메시지를 불러와요</span>}</div>
        ) : (
          items.length > 0 && <p className="py-3 text-center text-caption text-fg-muted">대화의 시작이에요</p>
        )}

        {items.map((m, i) => {
          const before = items[i - 1];
          const newDay = !before || dayOf(before) !== dayOf(m);
          const grouped =
            !newDay &&
            before.type === "TEXT" &&
            m.type === "TEXT" &&
            before.senderId === m.senderId &&
            Date.parse(m.createdAt) - Date.parse(before.createdAt) < GROUP_GAP_MS;
          const mine = m.senderId === memberId;
          return (
            <div key={m.key}>
              {newDay && <ChatDateDivider iso={m.createdAt} />}
              {m.type === "SYSTEM" ? (
                <ChatSystemMessage message={m} />
              ) : (
                <ChatMessageBubble
                  message={m}
                  mine={mine}
                  sender={mine ? null : counterpart}
                  grouped={grouped}
                  unreadByOther={mine && m.id !== null && (counterpartRead ?? 0) < m.id}
                  onRetry={() => retryMessage(roomId, m.key)}
                  onDiscard={() => discardMessage(roomId, m.key)}
                />
              )}
            </div>
          );
        })}

        {typing && counterpart && (
          <p className="mt-3 ml-10 inline-flex items-center gap-1.5 text-caption text-fg-muted" role="status">
            <span className="inline-flex gap-0.5" aria-hidden>
              {[0, 1, 2].map((d) => (
                <span key={d} className="size-1.5 animate-pulse rounded-full bg-fg-muted" style={{ animationDelay: `${d * 160}ms` }} />
              ))}
            </span>
            {counterpart.nickname}님이 입력 중…
          </p>
        )}
      </div>

      {!atBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-point px-3.5 py-2 text-caption font-semibold text-white shadow-lg"
        >
          <ArrowDown size={14} aria-hidden />
          {unseen > 0 ? `새 메시지 ${unseen}개` : "맨 아래로"}
        </button>
      )}
    </div>
  );
}
