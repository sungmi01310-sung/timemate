"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Check, ChevronLeft, Circle, Lock, MapPin, Monitor, X } from "lucide-react";
import { Avatar, Badge, Card, ErrorState, LoadingRegion, Skeleton } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { ApiError } from "@/lib/api/client";
import { bookingApi, type BookingDetail } from "@/lib/api/bookings";
import { BOOKING_STATUS_META, DISPUTE_REASONS, displayStatus, formatBookingRange, formatKstDateTime } from "@/lib/booking/policy";
import { useAsync } from "@/lib/useAsync";
import { useNow } from "@/lib/useNow";
import { cx } from "@/lib/format";
import { TradeActions } from "./TradeActions";
import { ChatLinkButton } from "@/components/chat/ChatLinkButton";

/** 거래 상세 — /my/trades/[id] (신청자·제공자만 조회 가능, 그 외는 서버가 404) */
export function TradeDetail() {
  const { id } = useParams<{ id: string }>();
  const valid = /^\d+$/.test(id);
  const detail = useAsync(() => (valid ? bookingApi.detail(Number(id)) : Promise.reject(new ApiError(404, "not found"))), [id]);
  const notFound = detail.error instanceof ApiError && detail.error.status === 404;

  return (
    <div>
      <Link href="/my/trades" className="mb-3 inline-flex items-center gap-1 text-body-sm font-semibold text-fg-muted hover:text-fg">
        <ChevronLeft size={16} aria-hidden />
        신청 관리
      </Link>
      <h1 className="mb-5 text-h1">거래 상세</h1>

      {detail.loading ? (
        <LoadingRegion label="거래 정보를 불러오는 중">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-48 w-full rounded-lg" />
            <Skeleton className="h-64 w-full rounded-lg" />
          </div>
        </LoadingRegion>
      ) : detail.error || !detail.data ? (
        <Card>
          <ErrorState
            title={notFound ? "거래를 찾을 수 없어요" : "거래 정보를 불러오지 못했어요"}
            description={notFound ? "주소가 올바른지, 내가 참여한 거래인지 확인해 주세요." : undefined}
            onRetry={notFound ? undefined : detail.reload}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex flex-col gap-4">
            <TradeSummary booking={detail.data} onChanged={detail.reload} />
            <TradeTimeline booking={detail.data} />
          </div>
          <TradeHistory booking={detail.data} />
        </div>
      )}
    </div>
  );
}

/** 거래 요약 카드 — 상태·일정·상대방·코인 + 가능한 동작 */
export function TradeSummary({ booking: b, onChanged }: { booking: BookingDetail; onChanged: () => void }) {
  const now = useNow();
  const shown = displayStatus(b, now);
  const meta = BOOKING_STATUS_META[shown];
  const other = b.role === "PROVIDER" ? b.requester : b.provider;
  const myDone = b.role === "PROVIDER" ? b.providerCompletedAt : b.requesterCompletedAt;
  const otherDone = b.role === "PROVIDER" ? b.requesterCompletedAt : b.providerCompletedAt;

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <TalentImage src={b.talent.imageUrl ?? undefined} category={b.talent.category} className="aspect-[16/10] w-full shrink-0 rounded-md sm:w-40" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <Badge>{b.role === "PROVIDER" ? "내가 제공" : "내가 이용"}</Badge>
          </div>
          <Link href={`/talents/${b.talent.id}`} className="text-h3 hover:underline">
            {b.talent.title}
          </Link>
          <p className="text-body-sm text-fg-muted">{meta.description}</p>
        </div>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body-sm">
        <dt className="text-fg-muted">일정</dt>
        <dd className="font-semibold">{formatBookingRange(b.startAt, b.endAt, true)} (KST)</dd>
        <dt className="text-fg-muted">{b.role === "PROVIDER" ? "신청자" : "제공자"}</dt>
        <dd className="inline-flex items-center gap-1.5">
          <Avatar name={other.nickname} src={other.profileImageUrl ?? undefined} size={20} />
          {other.nickname}
        </dd>
        <dt className="text-fg-muted">진행 방식</dt>
        <dd className="inline-flex items-center gap-1">
          {b.meetingType === "OFFLINE" ? <MapPin size={14} aria-hidden /> : <Monitor size={14} aria-hidden />}
          {b.meetingType === "OFFLINE" ? `오프라인 · ${b.location ?? ""}` : "온라인"}
        </dd>
        <dt className="text-fg-muted">Time Coin</dt>
        <dd>
          <b>{b.requiredTimeCoin} TC</b> <CoinState booking={b} />
        </dd>
        {(b.status === "CONFIRMED" || b.status === "COMPLETED") && (
          <>
            <dt className="text-fg-muted">완료 확인</dt>
            <dd>
              나 {myDone ? "확인함" : "미확인"} · {other.nickname} {otherDone ? "확인함" : "미확인"}
            </dd>
          </>
        )}
        <dt className="text-fg-muted">메시지</dt>
        <dd className="whitespace-pre-line text-fg-secondary">{b.message}</dd>
        {b.rejectReason && (
          <>
            <dt className="text-fg-muted">거절 사유</dt>
            <dd className="text-error">{b.rejectReason}</dd>
          </>
        )}
        {b.dispute && (
          <>
            <dt className="text-fg-muted">문제 신고</dt>
            <dd>
              <p className="font-semibold text-error">
                {DISPUTE_REASONS.find((r) => r.value === b.dispute?.reason)?.label} · {b.dispute.reportedByMe ? "내가 신고" : `${other.nickname}님이 신고`}
              </p>
              <p className="whitespace-pre-line text-fg-secondary">{b.dispute.description}</p>
              <p className="text-caption text-fg-muted">운영자 확인 기능은 준비 중이에요. 확인 전까지 코인은 잠긴 상태로 보관돼요.</p>
            </dd>
          </>
        )}
      </dl>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <ChatLinkButton bookingId={b.id} />
        <TradeActions booking={b} onDone={onChanged} />
      </div>
    </Card>
  );
}

function CoinState({ booking: b }: { booking: BookingDetail }) {
  if (b.settlement) return <span className="text-fg-muted">· {formatKstDateTime(b.settlement.settledAt)} 정산 완료</span>;
  if (!b.coinLock) return <span className="text-fg-muted">· 확정 전 (아직 잠기지 않음)</span>;
  if (b.coinLock.status === "RELEASED") return <span className="text-fg-muted">· 취소로 신청자에게 반환됨</span>;
  return (
    <span className="inline-flex items-center gap-1 text-secondary">
      · <Lock size={13} aria-hidden /> 잠금 중{b.status === "DISPUTED" ? " (정산 보류)" : ""}
    </span>
  );
}

type Step = { label: string; at: string | null; state: "done" | "current" | "todo" | "stopped"; note?: string };

/** 거래 진행 타임라인 — 서버가 준 시각만 사용 */
function TradeTimeline({ booking: b }: { booking: BookingDetail }) {
  const now = useNow();
  const started = now !== null && Date.parse(b.startAt) <= now;
  const accepted = b.histories.find((h) => h.newStatus === "ACCEPTED");
  const ended = b.status === "REJECTED" || b.status === "CANCELLED";

  const steps: Step[] = [
    { label: "신청", at: b.createdAt, state: "done" },
    { label: "제공자 수락", at: accepted?.createdAt ?? null, state: accepted ? "done" : "todo" },
    { label: "거래 확정 · 코인 잠금", at: b.confirmedAt, state: b.confirmedAt ? "done" : "todo" },
    { label: "재능 교환 진행", at: b.confirmedAt && started ? b.startAt : null, state: b.confirmedAt && started ? "done" : "todo" },
    { label: "신청자 완료 확인", at: b.requesterCompletedAt, state: b.requesterCompletedAt ? "done" : "todo" },
    { label: "제공자 완료 확인", at: b.providerCompletedAt, state: b.providerCompletedAt ? "done" : "todo" },
    { label: "코인 정산", at: b.settlement?.settledAt ?? null, state: b.settlement ? "done" : "todo" },
  ];

  if (ended || b.status === "DISPUTED") {
    const cut = steps.findIndex((s) => s.state === "todo");
    const label = b.status === "REJECTED" ? "거절됨" : b.status === "CANCELLED" ? "취소됨" : "문제 신고 · 정산 보류";
    const at = b.status === "CANCELLED" ? b.cancelledAt : b.status === "DISPUTED" ? (b.dispute?.createdAt ?? null) : (b.histories.at(-1)?.createdAt ?? null);
    const note = b.status === "CANCELLED" && b.coinLock?.status === "RELEASED" ? `${b.coinLock.amount} TC 반환` : undefined;
    steps.splice(cut === -1 ? steps.length : cut, steps.length, { label, at, state: "stopped", note });
  } else {
    const next = steps.findIndex((s) => s.state === "todo");
    if (next !== -1) steps[next].state = "current";
  }

  return (
    <Card>
      <h2 className="mb-4 text-h3">진행 상황</h2>
      <ol className="flex flex-col">
        {steps.map((s, i) => (
          <li key={s.label} className="relative flex gap-3 pb-4 last:pb-0">
            {i < steps.length - 1 && <span aria-hidden className={cx("absolute top-6 left-[11px] h-[calc(100%-16px)] w-0.5", s.state === "done" ? "bg-secondary" : "bg-divider")} />}
            <span
              aria-hidden
              className={cx(
                "relative z-[1] flex size-6 shrink-0 items-center justify-center rounded-full",
                s.state === "done" && "bg-secondary text-white",
                s.state === "current" && "border-2 border-secondary bg-surface text-secondary",
                s.state === "todo" && "border-2 border-divider bg-surface text-fg-disabled",
                s.state === "stopped" && "bg-error text-white",
              )}
            >
              {s.state === "done" ? <Check size={14} /> : s.state === "stopped" ? <X size={14} /> : <Circle size={8} fill="currentColor" />}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cx("text-body-sm font-semibold", s.state === "todo" && "text-fg-muted", s.state === "stopped" && "text-error")}>
                {s.label}
                {s.state === "current" && <span className="ml-1.5 text-caption font-normal text-secondary">진행 대기</span>}
                <span className="sr-only">{s.state === "done" ? " (완료)" : s.state === "current" ? " (다음 단계)" : s.state === "stopped" ? " (중단)" : ""}</span>
              </p>
              {(s.at || s.note) && (
                <p className="text-caption text-fg-muted">
                  {s.at && formatKstDateTime(s.at)}
                  {s.note && ` · ${s.note}`}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** 상태 변경 이력 (서버 기록 그대로) */
function TradeHistory({ booking: b }: { booking: BookingDetail }) {
  return (
    <Card>
      <h2 className="mb-3 text-h3">변경 이력</h2>
      <ol className="flex flex-col gap-3 border-l-2 border-divider pl-4 text-body-sm">
        {b.histories.map((h, i) => (
          <li key={i}>
            <p className="font-semibold">
              {h.previousStatus && h.previousStatus !== h.newStatus ? `${BOOKING_STATUS_META[h.previousStatus].label} → ` : ""}
              {BOOKING_STATUS_META[h.newStatus].label}
            </p>
            <p className="text-caption text-fg-muted">
              {formatKstDateTime(h.createdAt)} · {h.changedBy.nickname}
              {h.reason && ` · ${h.reason}`}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  );
}
