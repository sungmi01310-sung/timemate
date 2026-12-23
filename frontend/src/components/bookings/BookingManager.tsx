"use client";

import { useState } from "react";
import Link from "next/link";
import { Inbox, Lock, MapPin, Monitor, Send } from "lucide-react";
import { Avatar, Badge, Button, EmptyState, ErrorState, LoadingRegion, Pagination, Skeleton, Tabs } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { bookingApi, type Booking } from "@/lib/api/bookings";
import { BOOKING_STATUS_META, displayStatus, formatBookingRange, formatKstDateTime, type BookingStatus } from "@/lib/booking/policy";
import { readSearchParam } from "@/lib/auth/policy";
import { useRefreshable } from "@/lib/useRefreshable";
import { useMyRealtime } from "@/lib/my/realtime";
import { useNow } from "@/lib/useNow";
import { cx } from "@/lib/format";
import { TradeActions } from "./TradeActions";
import { ChatLinkButton } from "@/components/chat/ChatLinkButton";

type Tab = "all" | "received" | "sent" | "confirmed" | "active" | "completed" | "cancelled";

/** 탭 → 기존 예약 목록 API 조건 (GET /bookings/all · /received · /me) */
const TABS: { value: Tab; label: string; box: "all" | "received" | "sent"; status?: BookingStatus; statusGroup?: "ACTIVE" | "CANCELLED"; empty: string }[] = [
  { value: "all", label: "전체", box: "all", empty: "아직 거래가 없어요" },
  { value: "received", label: "받은 신청", box: "received", empty: "아직 받은 신청이 없어요" },
  { value: "sent", label: "보낸 신청", box: "sent", empty: "아직 보낸 신청이 없어요" },
  { value: "confirmed", label: "확정", box: "all", status: "CONFIRMED", empty: "확정된 거래가 없어요" },
  { value: "active", label: "진행 중", box: "all", statusGroup: "ACTIVE", empty: "대기·수락·분쟁 중인 거래가 없어요" },
  { value: "completed", label: "완료", box: "all", status: "COMPLETED", empty: "완료된 거래가 없어요" },
  { value: "cancelled", label: "취소", box: "all", statusGroup: "CANCELLED", empty: "취소·거절된 거래가 없어요" },
];
const PAGE_SIZE = 10;

const counterpart = (b: Booking) => (b.role === "PROVIDER" ? b.requester : b.provider);

/** ?tab= (예전 링크 ?box=received|sent 도 받아 준다) */
function initialTab(): Tab {
  const t = readSearchParam("tab") ?? readSearchParam("box");
  return TABS.some((x) => x.value === t) ? (t as Tab) : "all";
}

/**
 * 거래 관리 (STEP 10) — 전체 / 받은 / 보낸 / 확정 / 진행 중 / 완료 / 취소
 * 기존 예약 API 를 그대로 쓴다. 상태는 서버 응답 그대로, 버튼은 서버가 준 actions 에 따라서만 보여준다 (TradeActions).
 * 처리 후·상대방이 처리했다는 소켓 신호(trade:updated)를 받으면 목록을 다시 조회한다 (화면에서 상태·코인을 바꾸지 않음).
 * 진행 중 = 신청 대기·수락(확정 대기)·진행·분쟁. "예약 확정"(코인 잠금) 거래는 "확정" 탭에 있다.
 */
export function BookingManager() {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [page, setPage] = useState(1);
  const conf = TABS.find((x) => x.value === tab)!;
  const list = useRefreshable(
    () => bookingApi.list(conf.box, { status: conf.status, statusGroup: conf.statusGroup, page, pageSize: PAGE_SIZE }),
    [tab, page],
  );
  useMyRealtime(list.refresh, ["trade:updated"]);

  const changeTab = (t: Tab) => {
    setTab(t);
    setPage(1);
    window.history.replaceState(null, "", `?tab=${t}`);
  };

  return (
    <div>
      <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">거래 관리</h1>
      <p className="mt-1.5 mb-6 text-body-sm text-fg-muted">수락된 신청을 확정하면 코인이 잠기고, 약속한 시간이 지나 양쪽이 완료를 확인하면 정산돼요.</p>

      <Tabs<Tab> ariaLabel="거래 구분" value={tab} onChange={changeTab} items={TABS.map(({ value, label }) => ({ value, label }))} className="mb-4" />

      {list.loading ? (
        <LoadingRegion label="거래 목록을 불러오는 중">
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-36 w-full rounded-lg" />
            ))}
          </div>
        </LoadingRegion>
      ) : list.error || !list.data ? (
        <div className="rounded-lg border border-divider bg-surface">
          <ErrorState title="거래 목록을 불러오지 못했어요" onRetry={list.reload} />
        </div>
      ) : !list.data.items.length ? (
        <div className="rounded-lg border border-divider bg-surface">
          <EmptyState
            icon={tab === "sent" ? <Send size={24} /> : <Inbox size={24} />}
            title={conf.empty}
            description={tab === "received" ? "재능을 등록하면 다른 회원의 신청을 받을 수 있어요." : "마음에 드는 재능을 찾아 신청해 보세요."}
            action={tab === "received" ? <Button href="/talents/new">재능 등록하기</Button> : <Button href="/talents">재능 찾기</Button>}
          />
        </div>
      ) : (
        <>
          {list.stale && (
            <p role="status" className="mb-3 rounded-md bg-warning-soft px-4 py-2.5 text-body-sm text-warning">
              최신 목록을 불러오지 못했어요.{" "}
              <button type="button" className="font-semibold underline" onClick={list.reload}>
                다시 불러오기
              </button>
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {list.data.items.map((b) => (
              <li key={b.id}>
                <BookingCard booking={b} onChanged={list.refresh} />
              </li>
            ))}
          </ul>
          <Pagination className="mt-6" page={list.data.page} totalPages={list.data.totalPages} onChange={setPage} />
        </>
      )}
    </div>
  );
}

function BookingCard({ booking: b, onChanged }: { booking: Booking; onChanged: () => void }) {
  const now = useNow();
  const meta = BOOKING_STATUS_META[displayStatus(b, now)];
  const other = counterpart(b);
  const myDone = b.role === "PROVIDER" ? b.providerCompletedAt : b.requesterCompletedAt;
  const coinNote = b.settlement ? " · 정산 완료" : b.coinLock?.status === "LOCKED" ? " · 잠금 중" : b.coinLock?.status === "RELEASED" ? " · 반환됨" : "";
  return (
    <article className="flex flex-col gap-4 rounded-xl border border-divider bg-surface p-4 transition-shadow hover:shadow-[0_6px_24px_rgb(23_25_29/0.06)] md:flex-row md:p-5">
      <TalentImage src={b.talent.imageUrl ?? undefined} category={b.talent.category} className="bg-pastel! aspect-[16/10] w-full shrink-0 rounded-md md:w-36" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          {b.talent.status === "INACTIVE" && <Badge>비활성 재능</Badge>}
          {b.status === "CONFIRMED" && myDone && <Badge tone="info">완료 확인함 · 상대방 대기</Badge>}
          <span className="ml-auto text-caption text-fg-muted">신청 {formatKstDateTime(b.createdAt)}</span>
        </div>
        <Link href={`/my/trades/${b.id}`} className="truncate font-semibold hover:underline">
          {b.talent.title}
        </Link>
        <p className="text-body-sm font-semibold">{formatBookingRange(b.startAt, b.endAt)}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-fg-muted">
          <span className="inline-flex items-center gap-1.5">
            <Avatar name={other.nickname} src={other.profileImageUrl ?? undefined} size={20} />
            {b.role === "PROVIDER" ? "신청자" : "제공자"} {other.nickname}
          </span>
          <span className="inline-flex items-center gap-1">
            {b.meetingType === "OFFLINE" ? <MapPin size={13} /> : <Monitor size={13} />}
            {b.meetingType === "OFFLINE" ? `오프라인 · ${b.location ?? ""}` : "온라인"}
          </span>
          <span className={cx("inline-flex items-center gap-1 rounded-sm px-1.5 font-semibold", b.coinLock?.status === "LOCKED" ? "bg-point-soft text-point-strong" : "bg-gray-100 text-fg-secondary")}>
            {b.coinLock?.status === "LOCKED" && <Lock size={13} aria-hidden />}
            {b.requiredTimeCoin} TC{coinNote}
          </span>
        </p>
        <p className="line-clamp-2 text-body-sm text-fg-secondary">&ldquo;{b.message}&rdquo;</p>
        {b.status === "REJECTED" && b.rejectReason && <p className="text-body-sm text-error">거절 사유: {b.rejectReason}</p>}

        <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="ghost" href={`/my/trades/${b.id}`}>
            상세 보기
          </Button>
          <ChatLinkButton bookingId={b.id} variant="ghost" />
          <TradeActions booking={b} onDone={onChanged} />
        </div>
      </div>
    </article>
  );
}
