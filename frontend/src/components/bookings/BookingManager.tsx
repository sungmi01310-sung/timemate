"use client";

import { useState } from "react";
import Link from "next/link";
import { Inbox, Lock, MapPin, Monitor, Send } from "lucide-react";
import { Avatar, Badge, Button, Chip, EmptyState, ErrorState, LoadingRegion, Pagination, Skeleton, Tabs } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { bookingApi, type Booking } from "@/lib/api/bookings";
import { BOOKING_STATUS_META, displayStatus, formatBookingRange, formatKstDateTime, type BookingStatus } from "@/lib/booking/policy";
import { readSearchParam } from "@/lib/auth/policy";
import { useAsync } from "@/lib/useAsync";
import { useNow } from "@/lib/useNow";
import { TradeActions } from "./TradeActions";
import { ChatLinkButton } from "@/components/chat/ChatLinkButton";

type Box = "received" | "sent";

/** "진행 중"은 DB 상태가 아니라 시작 시각이 지난 "예약 확정"이므로 필터에서는 "예약 확정"에 포함된다 */
const STATUS_FILTERS: (BookingStatus | null)[] = [null, "PENDING", "ACCEPTED", "CONFIRMED", "COMPLETED", "DISPUTED", "REJECTED", "CANCELLED"];
const PAGE_SIZE = 10;

const counterpart = (b: Booking) => (b.role === "PROVIDER" ? b.requester : b.provider);

/**
 * 신청 관리 — 받은 신청(제공자) / 보낸 신청(신청자)
 * 상태는 서버 응답 그대로 표시하고, 버튼은 서버가 준 actions 에 따라서만 보여준다 (TradeActions).
 * 처리 후에는 서버 응답으로 목록·지갑을 다시 불러온다 (화면에서 상태·코인을 임의로 바꾸지 않음).
 */
export function BookingManager() {
  const [box, setBox] = useState<Box>(() => (readSearchParam("box") === "sent" ? "sent" : "received"));
  const [status, setStatus] = useState<BookingStatus | null>(null);
  const [page, setPage] = useState(1);
  const list = useAsync(() => bookingApi.list(box, { status: status ?? undefined, page, pageSize: PAGE_SIZE }), [box, status, page]);

  const changeBox = (b: Box) => {
    setBox(b);
    setPage(1);
    window.history.replaceState(null, "", `?box=${b}`);
  };

  return (
    <div>
      <h1 className="text-h1">신청 관리</h1>
      <p className="mt-1 mb-5 text-body-sm text-fg-muted">수락된 신청을 확정하면 코인이 잠기고, 약속한 시간이 지나 양쪽이 완료를 확인하면 정산돼요.</p>

      <Tabs
        ariaLabel="신청 구분"
        value={box}
        onChange={changeBox}
        items={[
          { value: "received", label: "받은 신청" },
          { value: "sent", label: "보낸 신청" },
        ]}
      />

      <div className="my-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {STATUS_FILTERS.map((s) => (
          <Chip
            key={s ?? "all"}
            selected={status === s}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
          >
            {s ? BOOKING_STATUS_META[s].label : "전체"}
          </Chip>
        ))}
      </div>

      {list.loading ? (
        <LoadingRegion label="신청 목록을 불러오는 중">
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-36 w-full rounded-lg" />
            ))}
          </div>
        </LoadingRegion>
      ) : list.error ? (
        <div className="rounded-lg border border-divider bg-surface">
          <ErrorState title="신청 목록을 불러오지 못했어요" onRetry={list.reload} />
        </div>
      ) : !list.data?.items.length ? (
        <div className="rounded-lg border border-divider bg-surface">
          <EmptyState
            icon={box === "received" ? <Inbox size={24} /> : <Send size={24} />}
            title={status ? `${BOOKING_STATUS_META[status].label} 상태의 신청이 없어요` : box === "received" ? "아직 받은 신청이 없어요" : "아직 보낸 신청이 없어요"}
            description={box === "received" ? "재능을 등록하면 다른 회원의 신청을 받을 수 있어요." : "마음에 드는 재능을 찾아 신청해 보세요."}
            action={box === "received" ? <Button href="/talents/new">재능 등록하기</Button> : <Button href="/talents">재능 찾기</Button>}
          />
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {list.data.items.map((b) => (
              <li key={b.id}>
                <BookingCard booking={b} onChanged={list.reload} />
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
    <article className="flex flex-col gap-3 rounded-lg border border-divider bg-surface p-4 md:flex-row md:p-5">
      <TalentImage src={b.talent.imageUrl ?? undefined} category={b.talent.category} className="aspect-[16/10] w-full shrink-0 rounded-md md:w-36" />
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
          <span className="inline-flex items-center gap-1">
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
