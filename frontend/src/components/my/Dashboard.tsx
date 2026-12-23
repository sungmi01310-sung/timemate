"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Coins,
  Flag,
  Hourglass,
  Lock,
  MessageSquare,
  PenLine,
  ReceiptText,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingRegion, RelativeTime, Skeleton, Tabs } from "@/components/common";
import { CoinFlowChart } from "@/components/coin/CoinFlowChart";
import { ChatLinkButton } from "@/components/chat/ChatLinkButton";
import { myApi, type CalendarEvent, type Dashboard as DashboardData, type DashboardRecent, type DashboardTrade } from "@/lib/api/my";
import type { StatisticsRange } from "@/lib/api/wallet";
import { BOOKING_STATUS_META, formatBookingRange, formatDateKey } from "@/lib/booking/policy";
import { CALENDAR_TYPE_META, eventStatusLabel, kstDate, kstTime, lastDayOf } from "@/lib/my/calendarMeta";
import { useMyRealtime } from "@/lib/my/realtime";
import { useRefreshable } from "@/lib/useRefreshable";
import { cx } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";

const RANGES: { value: StatisticsRange; label: string }[] = [
  { value: "7d", label: "7일" },
  { value: "30d", label: "30일" },
  { value: "90d", label: "3개월" },
];

const hours = (min: number) => (min % 60 ? `${(min / 60).toFixed(1)}시간` : `${min / 60}시간`);

/**
 * /my — 개인 대시보드 (STEP 10)
 * 모든 숫자는 서버 집계(GET /members/me/dashboard, /activity-summary) 그대로 보여 준다. 화면에서 수치를 만들지 않는다.
 * 거래·코인·모임·챌린지가 바뀌었다는 소켓 신호를 받으면 화면을 지우지 않고 다시 조회한다.
 */
export function Dashboard() {
  const userId = useAuthStore((s) => s.user?.id);
  const [range, setRange] = useState<StatisticsRange>("30d");
  const dash = useRefreshable(() => myApi.dashboard(), [userId]);
  const growth = useRefreshable(() => myApi.activitySummary(range), [userId, range]);

  useMyRealtime(() => {
    dash.refresh();
    growth.refresh();
  });

  if (dash.loading) {
    return (
      <LoadingRegion label="대시보드를 불러오는 중">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-36 w-full" />
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </LoadingRegion>
    );
  }
  if (dash.error || !dash.data) {
    return (
      <Card>
        <ErrorState title="대시보드를 불러오지 못했어요" onRetry={dash.reload} />
      </Card>
    );
  }
  const d = dash.data;

  return (
    <div className="flex flex-col gap-5">
      <Hero data={d} />
      {dash.stale && (
        <p role="status" className="rounded-md bg-warning-soft px-4 py-2.5 text-body-sm text-warning">
          최신 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.{" "}
          <button type="button" className="font-semibold underline" onClick={dash.refresh}>
            다시 불러오기
          </button>
        </p>
      )}

      {/* 1순위: 지금 처리할 거래(넓게) + 코인 */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <ActiveTrades trades={d.activeTrades} total={d.activeTradeCount} />
        <CoinSummary coin={d.coin} />
      </div>

      {/* 2순위: 다가오는 일정 · 나의 활동 */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Upcoming events={d.upcoming} />
        <ActivitySummary data={d} />
      </div>

      <Card>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-h3">성장 기록</h2>
            <p className="text-caption text-fg-muted">정산이 끝난 거래만 기록돼요 · 1 TC = 재능 1시간</p>
          </div>
          <Tabs ariaLabel="기간" value={range} onChange={setRange} items={RANGES} variant="pill" />
        </div>
        {growth.loading ? (
          <LoadingRegion label="성장 기록을 불러오는 중">
            <Skeleton className="mt-3 h-64 w-full" />
          </LoadingRegion>
        ) : growth.error || !growth.data ? (
          <ErrorState title="성장 기록을 불러오지 못했어요" onRetry={growth.reload} />
        ) : (
          <>
            <dl className="my-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MiniStat label="완료 거래" value={`${growth.data.completedTrades}건`} />
              <MiniStat label="제공 · 이용" value={`${hours(growth.data.providedMinutes)} · ${hours(growth.data.usedMinutes)}`} />
              <MiniStat label="챌린지 인증" value={`${growth.data.checkIns}회`} />
              <MiniStat label="게시글 · 댓글" value={`${growth.data.posts} · ${growth.data.comments}`} />
            </dl>
            <CoinFlowChart data={growth.data.coin} />
          </>
        )}
      </Card>

      <Recent items={d.recent} />
    </div>
  );
}

/* ── 인사 ─────────────────────────────────────────────── */
function Hero({ data }: { data: DashboardData }) {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-surface px-5 py-7 md:px-8 md:py-9">
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-pastel opacity-40 blur-3xl" />
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <p className="text-caption font-bold tracking-[0.16em] text-point uppercase">My Workspace</p>
          <h1 className="mt-2 text-[clamp(1.5rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">
            <span className="text-brand-gradient">{data.profile.nickname}</span>님, 오늘도 성장해 볼까요?
          </h1>
          <p className="mt-2 text-body-sm text-fg-muted">당신이 나눈 시간이 새로운 가능성이 되고 있어요.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button href="/my/calendar" size="sm" variant="outline" leftIcon={<CalendarDays size={16} />}>
            캘린더
          </Button>
          <Button href="/talents/new" size="sm" leftIcon={<Sparkles size={16} />}>
            재능 등록
          </Button>
        </div>
      </div>
    </section>
  );
}

/* ── 코인 요약 ─────────────────────────────────────────── */
function CoinSummary({ coin }: { coin: DashboardData["coin"] }) {
  const month = Number(coin.month.slice(5));
  return (
    <section className="flex flex-col rounded-2xl bg-[linear-gradient(135deg,#2347c2,#3867ed_55%,#5aa6f0)] p-5 text-white md:p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-h3">Time Coin</h2>
        <Link href="/my/coin" className="inline-flex items-center gap-0.5 text-caption font-semibold text-white/85 hover:text-white">
          지갑 보기
          <ArrowRight size={14} aria-hidden />
        </Link>
      </div>
      <div className="mb-5 flex items-baseline gap-2">
        <span className="text-caption text-white/75">총 보유</span>
        <strong className="text-[40px] leading-none font-bold tracking-tight">{coin.totalBalance}</strong>
        <span className="font-semibold text-white/80">TC</span>
      </div>
      <dl className="grid flex-1 grid-cols-2 gap-2">
        <IconStat tone="onBlue" icon={Wallet} label="사용 가능" value={`${coin.availableBalance} TC`} />
        <IconStat tone="onBlue" icon={Lock} label="잠금 (거래 확정)" value={`${coin.lockedBalance} TC`} />
        <IconStat tone="onBlue" icon={TrendingUp} label={`${month}월 적립`} value={`${coin.monthEarned > 0 ? "+" : ""}${coin.monthEarned} TC`} />
        <IconStat tone="onBlue" icon={TrendingDown} label={`${month}월 사용`} value={`${coin.monthSpent} TC`} />
      </dl>
    </section>
  );
}

/* ── 활동 요약 ─────────────────────────────────────────── */
function ActivitySummary({ data }: { data: DashboardData }) {
  const a = data.activity;
  return (
    <Card className="flex flex-col">
      <CardHead title="나의 활동" />
      <dl className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
        <IconStat icon={Clock} label="제공한 시간" value={hours(a.providedMinutes)} />
        <IconStat icon={Hourglass} label="이용한 시간" value={hours(a.usedMinutes)} />
        <IconStat icon={CheckCircle2} label="완료한 거래" value={`${a.completedTrades}건`} href="/my/trades?tab=completed" />
        <IconStat icon={Sparkles} label="공개 중인 재능" value={`${a.talentCount}개`} href="/my/talents" />
        <IconStat icon={Users} label="참여 중인 스터디" value={`${a.studyCount}개`} href="/my/community?tab=groups" />
        <IconStat icon={Flag} label="참여 중인 챌린지" value={`${a.challengeCount}개`} href="/my/community?tab=challenges" />
      </dl>
    </Card>
  );
}

/* ── 다가오는 일정 ─────────────────────────────────────── */
function Upcoming({ events }: { events: CalendarEvent[] }) {
  return (
    <Card>
      <CardHead title="다가오는 일정" href="/my/calendar" linkLabel="캘린더" />
      {events.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={24} />}
          title="2주 안에 예정된 일정이 없어요"
          description="재능 교환을 신청하거나 개인 일정을 추가해 보세요."
          action={
            <Button href="/my/calendar" size="sm" variant="secondary">
              일정 추가
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {events.map((e) => (
            <li key={e.id}>
              <EventRow event={e} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function EventRow({ event: e }: { event: CalendarEvent }) {
  const meta = CALENDAR_TYPE_META[e.colorType];
  const Icon = meta.icon;
  const status = eventStatusLabel(e);
  const start = kstDate(e.startAt);
  const last = lastDayOf(e);
  const when = e.allDay
    ? start === last
      ? `${formatDateKey(start)} · 종일`
      : `${formatDateKey(start)} ~ ${formatDateKey(last)}`
    : `${formatDateKey(start)} ${kstTime(e.startAt)} ~ ${kstTime(e.endAt)}`;
  const body = (
    <div className={cx("flex items-start gap-3 rounded-md border-l-4 border-current px-3.5 py-3", meta.bar, e.tentative && "border-dashed")}>
      <span className={cx("mt-0.5 shrink-0", meta.text)}>
        <Icon size={18} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cx("text-caption font-semibold", meta.text)}>{meta.label}</span>
          {status && <span className="text-caption text-fg-muted">· {status}</span>}
        </div>
        <p className="truncate font-semibold text-fg">{e.title}</p>
        <p className="text-caption text-fg-secondary">{when}</p>
      </div>
    </div>
  );
  return e.detailUrl ? (
    <Link href={e.detailUrl} className={cx("block rounded-md transition-opacity hover:opacity-85", meta.text)}>
      {body}
    </Link>
  ) : (
    <div className={meta.text}>{body}</div>
  );
}

/* ── 진행 중인 거래 ────────────────────────────────────── */
function ActiveTrades({ trades, total }: { trades: DashboardTrade[]; total: number }) {
  return (
    <Card>
      <p className="mb-1 text-caption font-bold text-point">지금 확인할 일</p>
      <CardHead title={`진행 중인 거래${total ? ` ${total}` : ""}`} href="/my/trades" linkLabel="거래 관리" />
      {trades.length === 0 ? (
        <EmptyState
          icon={<ReceiptText size={24} />}
          title="진행 중인 거래가 없어요"
          description="배우고 싶은 재능을 찾아 교환을 신청해 보세요."
          action={
            <Button href="/talents" size="sm" variant="secondary">
              재능 찾기
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-divider">
          {trades.map((t) => {
            const meta = BOOKING_STATUS_META[t.status];
            return (
              <li key={t.bookingId} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      <span className="text-caption text-fg-muted">{t.role === "PROVIDER" ? "내가 제공" : "내가 이용"}</span>
                    </div>
                    <p className="truncate font-semibold">{t.talentTitle}</p>
                    <p className="text-caption text-fg-secondary">
                      {t.counterpartNickname}님 · {formatBookingRange(t.startAt, t.endAt)} · {t.requiredTimeCoin} TC
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <ChatLinkButton bookingId={t.bookingId} />
                  <Button size="sm" variant="ghost" href={`/my/trades/${t.bookingId}`} rightIcon={<ArrowRight size={14} />}>
                    상세
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ── 최근 활동 ─────────────────────────────────────────── */
const RECENT_ICON: Record<DashboardRecent["type"], LucideIcon> = {
  TRADE: ReceiptText,
  COIN: Coins,
  POST: PenLine,
  COMMENT: MessageSquare,
  CHECK_IN: Flag,
};

function Recent({ items }: { items: DashboardRecent[] }) {
  return (
    <Card>
      <CardHead title="최근 활동" />
      {items.length === 0 ? (
        <EmptyState icon={<Sparkles size={24} />} title="아직 활동 기록이 없어요" description="재능을 나누거나 커뮤니티에 참여하면 여기에 쌓여요." />
      ) : (
        <ul className="divide-y divide-divider">
          {items.map((r) => {
            const Icon = RECENT_ICON[r.type];
            const inner = (
              <>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-point-soft text-point-strong">
                  <Icon size={16} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-semibold">{r.title}</p>
                  {r.description && <p className="truncate text-caption text-fg-muted">{r.description}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  {r.amount !== null && r.amount !== 0 && (
                    <span className={cx("text-body-sm font-bold", r.amount > 0 ? "text-point-strong" : "text-fg-secondary")}>
                      {r.amount > 0 ? `+${r.amount}` : r.amount} TC
                    </span>
                  )}
                  <RelativeTime iso={r.at} className="text-caption text-fg-muted" />
                </div>
              </>
            );
            return (
              <li key={r.id}>
                {r.url ? (
                  <Link href={r.url} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-surface-hover">
                    {inner}
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 py-2.5">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ── 공통 조각 ─────────────────────────────────────────── */
function CardHead({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-[1.25rem] font-bold tracking-tight">{title}</h2>
      {href && (
        <Link href={href} className="inline-flex items-center gap-0.5 text-caption font-semibold text-fg-secondary hover:text-fg">
          {linkLabel}
          <ArrowRight size={14} aria-hidden />
        </Link>
      )}
    </div>
  );
}

function IconStat({ icon: Icon, label, value, href, tone }: { icon: LucideIcon; label: string; value: string; href?: string; tone?: "onBlue" }) {
  const blue = tone === "onBlue";
  const body = (
    <>
      <dt className={cx("flex items-center gap-1.5 text-caption", blue ? "text-white/75" : "text-fg-muted")}>
        <Icon size={14} aria-hidden />
        {label}
      </dt>
      <dd className="mt-1 text-[17px] font-bold">{value}</dd>
    </>
  );
  const cls = blue ? "rounded-xl bg-white/14 px-3.5 py-3" : "rounded-xl bg-gray-100 px-3.5 py-3";
  return href ? (
    <Link href={href} className={`${cls} block transition-colors hover:bg-point-soft`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-gray-100 px-3.5 py-3">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="mt-0.5 font-bold">{value}</dd>
    </div>
  );
}
