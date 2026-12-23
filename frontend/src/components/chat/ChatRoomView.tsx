"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ChevronLeft, ReceiptText, WifiOff } from "lucide-react";
import { Avatar, Button, ErrorState, Skeleton, Spinner } from "@/components/common";
import { cx } from "@/lib/format";
import { BOOKING_STATUS_META, displayStatus } from "@/lib/booking/policy";
import { useNow } from "@/lib/useNow";
import { RelativeTime } from "@/components/common/RelativeTime";
import { useAuthStore } from "@/store/authStore";
import { closeRoom, openRoom, useChatStore, type ConnectionState } from "@/store/chatStore";
import { ChatInput } from "./ChatInput";
import { ChatMessageList } from "./ChatMessageList";
import { ChatTradePanel, TradeDrawer } from "./ChatTradePanel";

/** 채팅방 — 헤더 · 메시지 · 입력 (+ xl 이상에서 오른쪽 거래 패널) */
export function ChatRoomView() {
  const { roomId: raw } = useParams<{ roomId: string }>();
  const roomId = /^\d+$/.test(raw) ? Number(raw) : null;
  const memberId = useAuthStore((s) => s.member?.id ?? null);

  useEffect(() => {
    if (roomId === null) return;
    void openRoom(roomId);
    return () => closeRoom(roomId);
  }, [roomId]);

  if (roomId === null || memberId === null) return <RoomError status={404} message="채팅방을 찾을 수 없어요." />;
  return <Room roomId={roomId} memberId={memberId} />;
}

function Room({ roomId, memberId }: { roomId: number; memberId: number }) {
  const detail = useChatStore((s) => s.details[roomId]);
  const error = useChatStore((s) => s.detailError[roomId]);
  const room = useChatStore((s) => s.messages[roomId]);
  const connection = useChatStore((s) => s.connection);
  const counterpartRead = useChatStore((s) => s.counterpartRead[roomId] ?? null);
  const typingId = useChatStore((s) => s.typing[roomId] ?? null);
  const online = useChatStore((s) => (detail ? (s.presence[detail.counterpart.id] ?? detail.counterpartOnline) : false));
  const lastSeen = useChatStore((s) => (detail ? (s.lastSeen[detail.counterpart.id] ?? detail.counterpartLastSeenAt ?? null) : null));
  const connectionError = useChatStore((s) => s.connectionError);
  const now = useNow();
  const [tradeOpen, setTradeOpen] = useState(false);

  if (error && !detail) return <RoomError status={error.status} message={error.message} onRetry={() => void openRoom(roomId)} />;

  const meta = detail ? BOOKING_STATUS_META[displayStatus(detail.booking, now)] : null;
  const offline = connection !== "connected";

  return (
    <div className="flex min-h-0 flex-1" data-chat-room>
      <section aria-label="대화" className="flex min-w-0 flex-1 flex-col bg-bg">
        <header className="flex items-center gap-2 border-b border-divider bg-surface px-2 py-2 md:px-4">
          <Link href="/chat" className="flex size-10 items-center justify-center rounded-full text-fg-muted hover:bg-surface-hover md:hidden" aria-label="채팅 목록으로">
            <ChevronLeft size={22} />
          </Link>
          {detail ? (
            <>
              <span className="relative shrink-0">
                <Avatar name={detail.counterpart.nickname} src={detail.counterpart.profileImageUrl ?? undefined} size={38} />
                {online && <span className="absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-surface bg-success" aria-hidden />}
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5">
                  <strong className="truncate">{detail.counterpart.nickname}</strong>
                  <span className={cx("inline-flex shrink-0 items-center gap-1 text-caption", online ? "font-semibold text-success" : "text-fg-muted")}>
                    <span className={cx("size-1.5 rounded-full", online ? "bg-success" : "bg-gray-300")} aria-hidden />
                    {online ? "접속 중" : "오프라인"}
                    {!online && lastSeen && (
                      <span className="max-sm:hidden">
                        · <RelativeTime iso={lastSeen} /> 접속
                      </span>
                    )}
                  </span>
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-caption text-fg-muted">
                  {meta && <span className="shrink-0 font-semibold text-point-strong">{meta.label}</span>}
                  {meta && <span aria-hidden>·</span>}
                  <span className="truncate">{detail.booking.talentTitle}</span>
                </span>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center gap-2">
              <Skeleton className="size-[38px] rounded-full" />
              <Skeleton className="h-4 w-32" />
            </div>
          )}
          <ConnectionStatus state={connection} reason={connectionError} />
          {detail && (
            <Button variant="outline" size="sm" leftIcon={<ReceiptText size={16} />} onClick={() => setTradeOpen(true)} className="xl:hidden">
              거래 정보
            </Button>
          )}
        </header>

        {!room || room.loading ? (
          <div className="flex flex-1 items-center justify-center text-fg-muted">
            <Spinner size={24} label="메시지를 불러오는 중" />
          </div>
        ) : room.error && room.items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center">
            <ErrorState title="메시지를 불러오지 못했어요" onRetry={() => void openRoom(roomId)} />
          </div>
        ) : (
          <ChatMessageList
            roomId={roomId}
            memberId={memberId}
            counterpart={detail?.counterpart ?? null}
            counterpartRead={counterpartRead}
            room={room}
            typing={typingId !== null}
          />
        )}

        <ChatInput
          roomId={roomId}
          disabled={!detail || detail.readOnly}
          disabledReason={detail?.readOnly ? "거절·취소된 거래의 채팅방이에요. 이전 대화는 계속 볼 수 있어요." : undefined}
          offline={offline}
        />
      </section>

      {detail && (
        <>
          <aside aria-label="거래 정보" className="hidden w-90 shrink-0 overflow-y-auto border-l border-divider bg-surface xl:block">
            <h2 className="border-b border-divider px-5 pt-5 pb-4 text-[1.125rem] font-bold tracking-tight">거래 정보</h2>
            <ChatTradePanel bookingId={detail.bookingId} />
          </aside>
          <TradeDrawer open={tradeOpen} onClose={() => setTradeOpen(false)}>
            <ChatTradePanel bookingId={detail.bookingId} />
          </TradeDrawer>
        </>
      )}
    </div>
  );
}

/**
 * 소켓 연결 상태 — chatStore 의 ConnectionState 를 그대로 보여 준다
 * connected: 실시간 연결됨 / connecting: 연결하는 중 / reconnecting: 다시 연결하는 중 / idle: 연결 끊김
 * (서버가 별도 오류 상태를 주지 않아 Error 는 "연결 끊김"으로 함께 표시한다)
 */
function ConnectionStatus({ state, reason }: { state: ConnectionState; reason: string | null }) {
  if (state === "connected") {
    return (
      <span role="status" className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-point-soft px-2.5 py-1 text-caption font-semibold text-point-strong max-sm:hidden">
        <span className="relative flex size-2" aria-hidden>
          <span className="absolute inset-0 animate-ping rounded-full bg-point/50 motion-reduce:animate-none" />
          <span className="relative size-2 rounded-full bg-point" />
        </span>
        실시간 연결됨
      </span>
    );
  }
  const LABEL: Record<Exclude<ConnectionState, "connected">, string> = {
    idle: "연결 끊김",
    connecting: "연결하는 중",
    reconnecting: "다시 연결하는 중",
    disconnected: "인터넷 연결 없음",
    auth_failed: "인증 실패",
    error: "연결 오류",
  };
  const label = LABEL[state];
  const waiting = state === "connecting" || state === "reconnecting";
  return (
    <span
      role="status"
      title={reason ?? undefined}
      className={cx(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-caption font-semibold",
        waiting ? "bg-warning-soft text-warning" : "bg-error-soft text-error",
      )}
    >
      {waiting ? <Spinner size={12} /> : <WifiOff size={13} aria-hidden />}
      <span className="max-sm:sr-only">{label}</span>
    </span>
  );
}

function RoomError({ status, message, onRetry }: { status: number; message: string; onRetry?: () => void }) {
  const notFound = status === 404;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-bg p-6" data-chat-room>
      <ErrorState
        title={notFound ? "채팅방을 찾을 수 없어요" : "채팅방을 불러오지 못했어요"}
        description={notFound ? "주소가 올바른지, 내가 참여한 거래인지 확인해 주세요." : message}
        onRetry={notFound ? undefined : onRetry}
      />
      <Button href="/chat" variant="outline" size="sm">
        채팅 목록으로
      </Button>
    </div>
  );
}
