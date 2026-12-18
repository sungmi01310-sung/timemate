"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Lock, MapPin, Monitor, X } from "lucide-react";
import { Badge, Button, ErrorState, Skeleton } from "@/components/common";
import { TradeActions } from "@/components/bookings/TradeActions";
import { bookingApi, type BookingDetail } from "@/lib/api/bookings";
import { BOOKING_STATUS_META, displayStatus, formatBookingRange, formatKstDateTime } from "@/lib/booking/policy";
import { useAsync } from "@/lib/useAsync";
import { useNow } from "@/lib/useNow";
import { useChatStore } from "@/store/chatStore";

/**
 * 거래 패널 — 예약 상태·코인·가능한 동작
 * - 상태는 채팅에 저장하지 않고 GET /bookings/:id (STEP 6·8 API) 로 매번 조회한다.
 * - 버튼은 기존 TradeActions 를 그대로 쓴다 → 확정·완료·취소·신고는 기존 REST(TradeService 트랜잭션)로 처리
 * - trade:updated 를 받으면(상대가 처리) 다시 조회한다.
 */
export function ChatTradePanel({ bookingId }: { bookingId: number }) {
  const version = useChatStore((s) => s.tradeVersion[bookingId] ?? 0);
  const detail = useAsync(() => bookingApi.detail(bookingId), [bookingId, version]);

  if (detail.loading && !detail.data) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="거래 정보를 불러오는 중">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (detail.error || !detail.data) return <ErrorState title="거래 정보를 불러오지 못했어요" onRetry={detail.reload} />;
  return <TradeInfo booking={detail.data} onChanged={detail.reload} />;
}

function TradeInfo({ booking: b, onChanged }: { booking: BookingDetail; onChanged: () => void }) {
  const now = useNow();
  const meta = BOOKING_STATUS_META[displayStatus(b, now)];
  const myDone = b.role === "PROVIDER" ? b.providerCompletedAt : b.requesterCompletedAt;
  const otherDone = b.role === "PROVIDER" ? b.requesterCompletedAt : b.providerCompletedAt;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        <Badge>{b.role === "PROVIDER" ? "내가 제공" : "내가 이용"}</Badge>
      </div>
      <div className="flex flex-col gap-1">
        <Link href={`/talents/${b.talent.id}`} className="text-h3 hover:underline">
          {b.talent.title}
        </Link>
        <p className="text-body-sm text-fg-muted">{meta.description}</p>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-body-sm">
        <dt className="text-fg-muted">일정</dt>
        <dd className="font-semibold">{formatBookingRange(b.startAt, b.endAt)}</dd>
        <dt className="text-fg-muted">방식</dt>
        <dd className="inline-flex items-center gap-1">
          {b.meetingType === "OFFLINE" ? <MapPin size={14} aria-hidden /> : <Monitor size={14} aria-hidden />}
          {b.meetingType === "OFFLINE" ? `오프라인 · ${b.location ?? ""}` : "온라인"}
        </dd>
        <dt className="text-fg-muted">코인</dt>
        <dd>
          <b>{b.requiredTimeCoin} TC</b>{" "}
          <span className="text-fg-muted">
            {b.settlement
              ? `· ${formatKstDateTime(b.settlement.settledAt)} 정산`
              : !b.coinLock
                ? "· 확정 전"
                : b.coinLock.status === "RELEASED"
                  ? "· 반환됨"
                  : ""}
          </span>
          {b.coinLock?.status === "LOCKED" && (
            <span className="ml-1 inline-flex items-center gap-0.5 text-caption font-semibold text-secondary">
              <Lock size={12} aria-hidden />
              잠김
            </span>
          )}
        </dd>
        {(b.status === "CONFIRMED" || b.status === "COMPLETED") && (
          <>
            <dt className="text-fg-muted">완료</dt>
            <dd>
              나 {myDone ? "확인" : "미확인"} · 상대 {otherDone ? "확인" : "미확인"}
            </dd>
          </>
        )}
      </dl>

      <TradeActions booking={b} onDone={onChanged} className="justify-start" />

      <Link href={`/my/trades/${b.id}`} className="inline-flex items-center gap-0.5 text-body-sm font-semibold text-secondary hover:underline">
        거래 상세·이력 보기
        <ChevronRight size={16} aria-hidden />
      </Link>
    </div>
  );
}

/**
 * 태블릿: 오른쪽 drawer / 모바일: 하단 시트
 * (모달보다 아래 z-index → 패널 안 버튼이 여는 확인 모달이 위에 뜬다)
 */
export function TradeDrawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // 확인 모달이 열려 있으면 그 모달이 ESC 를 처리한다
      if (e.key === "Escape" && !document.querySelector('[role="dialog"][aria-modal="true"]:not([data-drawer])')) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prevFocus?.focus?.();
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-90 flex animate-fade-in items-end bg-navy/40 md:items-stretch md:justify-end" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        data-drawer
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[85dvh] w-full animate-sheet flex-col rounded-t-2xl bg-surface pb-[env(safe-area-inset-bottom)] shadow-lg outline-none md:max-h-none md:w-[380px] md:animate-rise md:rounded-none"
      >
        <header className="flex items-center justify-between border-b border-divider px-4 py-3">
          <h2 id={titleId} className="text-h3">
            거래 정보
          </h2>
          <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="거래 정보 닫기">
            <X size={18} />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
