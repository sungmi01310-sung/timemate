"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronRight, Lock, MapPin, Monitor, X } from "lucide-react";
import { Button, ErrorState, Skeleton } from "@/components/common";
import { CoinLockBadge, TradeProgress, coinLockState } from "@/components/bookings/TradeProgress";
import { TradeActions } from "@/components/bookings/TradeActions";
import { bookingApi, type BookingDetail } from "@/lib/api/bookings";
import { BOOKING_STATUS_META, displayStatus, formatBookingRange } from "@/lib/booking/policy";
import { cx } from "@/lib/format";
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

  const lock = coinLockState(b);
  const mine = b.role === "PROVIDER" ? "PROVIDER" : "REQUESTER";

  return (
    <div className="flex flex-col gap-5 p-5">
      {/* 재능 · 현재 상태 */}
      <div className="flex flex-col gap-2">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-sm bg-point-soft px-2 py-1 text-caption font-bold text-point-strong">
          <span className="size-1.5 rounded-full bg-point" aria-hidden />
          {meta.label}
        </span>
        <Link href={`/talents/${b.talent.id}`} className="text-[1.0625rem] leading-snug font-bold tracking-tight hover:underline">
          {b.talent.title}
        </Link>
        <p className="text-body-sm text-fg-muted">{meta.description}</p>
      </div>

      {/* 제공자 · 이용자 */}
      <dl className="grid grid-cols-2 gap-2 text-body-sm">
        {(
          [
            ["PROVIDER", "제공자", b.provider.nickname],
            ["REQUESTER", "이용자", b.requester.nickname],
          ] as const
        ).map(([role, label, name]) => (
          <div key={role} className={cx("rounded-md px-3 py-2.5", role === mine ? "bg-point-soft" : "bg-gray-100")}>
            <dt className="text-caption text-fg-muted">
              {label}
              {role === mine && <span className="ml-1 font-semibold text-point-strong">· 나</span>}
            </dt>
            <dd className="truncate font-semibold">{name}</dd>
          </div>
        ))}
      </dl>
      <p className="sr-only">{b.role === "PROVIDER" ? "내가 제공" : "내가 이용"}하는 거래예요.</p>

      {/* 일정 · 방식 */}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-body-sm">
        <dt className="inline-flex items-center gap-1 text-fg-muted">
          <CalendarDays size={14} aria-hidden />
          일정
        </dt>
        <dd className="font-semibold">{formatBookingRange(b.startAt, b.endAt)}</dd>
        <dt className="inline-flex items-center gap-1 text-fg-muted">
          {b.meetingType === "OFFLINE" ? <MapPin size={14} aria-hidden /> : <Monitor size={14} aria-hidden />}
          방식
        </dt>
        <dd>{b.meetingType === "OFFLINE" ? `오프라인 · ${b.location ?? ""}` : "온라인"}</dd>
      </dl>

      {/* 코인 · LOCK 상태 */}
      <div className="rounded-xl bg-sky-tint p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-caption font-semibold text-fg-secondary">
            <Lock size={13} aria-hidden />
            Time Coin
          </span>
          <CoinLockBadge booking={b} />
        </div>
        <p className="mt-1.5 text-[1.75rem] leading-none font-bold tracking-tight">
          {b.requiredTimeCoin}
          <span className="ml-1 text-body-md font-semibold text-fg-secondary">TC</span>
        </p>
        <p className="mt-2 text-caption text-fg-secondary">{lock.hint}</p>
        {(b.status === "CONFIRMED" || b.status === "COMPLETED") && (
          <p className="mt-2 text-caption font-semibold">
            완료 확인 · 나 {myDone ? "확인" : "미확인"} · 상대 {otherDone ? "확인" : "미확인"}
          </p>
        )}
      </div>

      {/* 진행 단계 */}
      <section aria-label="진행 상태">
        <h3 className="mb-3 text-body-sm font-bold">진행 상태</h3>
        <TradeProgress booking={b} compact />
      </section>

      <TradeActions booking={b} onDone={onChanged} className="justify-start" />
      <p className="text-caption text-fg-muted">일정 변경 제안은 아직 지원하지 않아요. 시작 전이라면 채팅으로 상의한 뒤 취소하고 새 일정으로 다시 신청할 수 있어요.</p>

      <Link href={`/my/trades/${b.id}`} className="inline-flex items-center gap-0.5 text-body-sm font-semibold text-point-strong hover:underline">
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
