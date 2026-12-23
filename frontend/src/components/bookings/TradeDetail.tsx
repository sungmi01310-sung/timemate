"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronLeft, Lock, MapPin, Monitor, PenLine } from "lucide-react";
import { Avatar, Badge, Button, Card, ErrorState, LoadingRegion, Skeleton } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { ApiError } from "@/lib/api/client";
import { bookingApi, type BookingDetail } from "@/lib/api/bookings";
import { BOOKING_STATUS_META, DISPUTE_REASONS, displayStatus, formatBookingRange, formatKstDateTime } from "@/lib/booking/policy";
import { useAsync } from "@/lib/useAsync";
import { useNow } from "@/lib/useNow";
import { TradeActions } from "./TradeActions";
import { CoinLockBadge, TradeProgress, coinLockState } from "./TradeProgress";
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
        거래 관리
      </Link>
      <h1 className="mb-6 text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">거래 상세</h1>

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
        <TalentImage src={b.talent.imageUrl ?? undefined} category={b.talent.category} className="bg-pastel! aspect-[16/10] w-full shrink-0 rounded-md sm:w-40" />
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
        <dt className="text-fg-muted">거래 번호</dt>
        <dd className="text-fg-secondary">#{b.id}</dd>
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

      <CoinPanel booking={b} />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <ChatLinkButton bookingId={b.id} />
        <TradeActions booking={b} onDone={onChanged} />
      </div>
    </Card>
  );
}

/** 코인 잠금 카드 — 서버 coinLock·settlement 만으로 상태를 정한다 */
function CoinPanel({ booking: b }: { booking: BookingDetail }) {
  const lock = coinLockState(b);
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-sky-tint p-4 sm:flex-row sm:items-center">
      <div className="flex items-baseline gap-1.5">
        <span className="text-[1.75rem] leading-none font-bold tracking-tight">{b.requiredTimeCoin}</span>
        <span className="font-semibold text-fg-secondary">TC</span>
      </div>
      <CoinLockBadge booking={b} />
      <p className="text-caption text-fg-secondary sm:ml-auto sm:max-w-[60%] sm:text-right">{lock.hint}</p>
    </div>
  );
}

function CoinState({ booking: b }: { booking: BookingDetail }) {
  if (b.settlement) return <span className="text-fg-muted">· {formatKstDateTime(b.settlement.settledAt)} 정산 완료</span>;
  if (!b.coinLock) return <span className="text-fg-muted">· 확정 전 (아직 잠기지 않음)</span>;
  if (b.coinLock.status === "RELEASED") return <span className="text-fg-muted">· 취소로 신청자에게 반환됨</span>;
  return (
    <span className="inline-flex items-center gap-1 text-point-strong">
      · <Lock size={13} aria-hidden /> 잠금 중{b.status === "DISPUTED" ? " (정산 보류)" : ""}
    </span>
  );
}

/** 거래 진행 타임라인 — 서버가 준 시각만 사용 (TradeProgress 공용) + 정산 후 후기 작성 안내 */
function TradeTimeline({ booking: b }: { booking: BookingDetail }) {
  return (
    <Card>
      <h2 className="mb-4 text-h3">진행 상황</h2>
      <TradeProgress booking={b} />
      {b.status === "COMPLETED" && (
        <div className="mt-5 flex flex-col gap-2 rounded-xl bg-sky-tint p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 text-body-sm font-bold">
              <PenLine size={15} aria-hidden className="text-point" />
              후기 작성
            </p>
            <p className="mt-0.5 text-caption text-fg-secondary">커뮤니티 글쓰기에서 카테고리 &lsquo;재능 후기&rsquo;를 고르고 이 거래를 선택하면 거래 인증 후기로 남겨져요.</p>
          </div>
          <Button size="sm" variant="outline" href="/community/write" className="shrink-0">
            후기 쓰러 가기
          </Button>
        </div>
      )}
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
