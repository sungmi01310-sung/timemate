"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Award, CalendarDays, Clock3, Coins, Flame, Handshake, Lock, MessageSquare, Sprout } from "lucide-react";
import { Button, Card, Chip, EmptyState, ErrorState, Input, LoadingRegion, Skeleton } from "@/components/common";
import {
  bucketLabel,
  bucketTitle,
  formatMinutes,
  statisticsApi,
  type Badge,
  type StatCategories,
  type StatPeriod,
  type StatQuery,
} from "@/lib/api/statistics";
import { useRefreshable } from "@/lib/useRefreshable";
import { useMyRealtime } from "@/lib/my/realtime";
import { categoryLabel, CATEGORIES, type CategoryId } from "@/types";
import { cx } from "@/lib/format";
import { chipActive } from "@/components/community/ListHero";
import { ActivityHeatmap } from "./ActivityHeatmap";
import { DOWN_COLOR, MirrorBarChart, UP_COLOR } from "./MirrorBarChart";

const PERIODS: { value: Exclude<StatPeriod, "custom">; label: string }[] = [
  { value: "7d", label: "7일" },
  { value: "30d", label: "30일" },
  { value: "90d", label: "3개월" },
  { value: "year", label: "올해" },
  { value: "all", label: "전체" },
];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const isCategory = (c: string): c is CategoryId => CATEGORIES.some((x) => x.id === c);

/**
 * 성장 통계 (STEP 11) — /my/stats
 * 모든 숫자는 서버 집계값(GET /statistics/me/*). 기간은 URL 에 남긴다.
 * 거래·코인·챌린지 변경 신호(소켓)가 오면 지금 화면을 유지한 채 다시 받는다.
 */
export function StatsPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const p = sp.get("period");
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  const custom = p === "custom" && DATE_RE.test(from) && DATE_RE.test(to);
  const query: StatQuery = custom ? { period: "custom", from, to } : { period: PERIODS.some((x) => x.value === p) ? (p as StatPeriod) : "30d" };

  const data = useRefreshable(
    () =>
      Promise.all([
        statisticsApi.summary(query),
        statisticsApi.trades(query),
        statisticsApi.wallet(query),
        statisticsApi.categories(query),
        statisticsApi.community(query),
      ]),
    [query.period, query.from, query.to],
  );
  const activity = useRefreshable(() => statisticsApi.activity(), []);
  useMyRealtime(() => {
    data.refresh();
    activity.refresh();
  }, ["trade:updated", "wallet:updated", "challenge:updated"]);

  const go = (q: StatQuery) => {
    const s = new URLSearchParams();
    if (q.period !== "30d") s.set("period", q.period);
    if (q.period === "custom" && q.from && q.to) {
      s.set("from", q.from);
      s.set("to", q.to);
    }
    router.replace(s.size ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <p className="text-caption font-bold tracking-[0.16em] text-point uppercase">Growth Report</p>
        <h1 className="mt-1 text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">당신의 시간이 만들어낸 성장</h1>
        <p className="mt-2 text-body-md text-fg-muted">나누고 배운 시간만큼, 당신의 가능성도 커지고 있어요.</p>
      </header>

      <PeriodPicker query={query} onChange={go} />

      {(data.stale || activity.stale) && (
        <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-body-sm text-fg-secondary">
          최신 통계를 불러오지 못했어요. 표시된 숫자는 이전에 받은 값이에요.{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => {
              data.refresh();
              activity.refresh();
            }}
          >
            다시 불러오기
          </button>
        </p>
      )}

      {data.loading ? (
        <LoadingRegion label="통계 불러오는 중">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-lg" />
            ))}
          </div>
          <Skeleton className="mt-4 h-72 rounded-lg" />
        </LoadingRegion>
      ) : data.error || !data.data ? (
        <Card padded={false} className="rounded-2xl!">
          <ErrorState title="통계를 불러오지 못했어요" onRetry={data.reload} />
        </Card>
      ) : (
        <StatsBody data={data.data} />
      )}

      <Card className="rounded-2xl!">
        <SectionTitle icon={<CalendarDays size={18} />} title="활동 기록" desc="최근 1년, 성장 활동이 있었던 날을 모아 봤어요." />
        {activity.loading ? (
          <Skeleton className="h-32 rounded-md" />
        ) : activity.error || !activity.data ? (
          <ErrorState title="활동 기록을 불러오지 못했어요" onRetry={activity.reload} />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-3 gap-3">
              <MiniStat label="활동한 날" value={`${activity.data.activeDays}일`} />
              <MiniStat label="현재 연속" value={`${activity.data.currentStreak}일`} />
              <MiniStat label="최장 연속" value={`${activity.data.longestStreak}일`} />
            </div>
            <ActivityHeatmap data={activity.data} />
          </>
        )}
      </Card>
    </div>
  );
}

function PeriodPicker({ query, onChange }: { query: StatQuery; onChange: (q: StatQuery) => void }) {
  const today = kstToday();
  const [open, setOpen] = useState(query.period === "custom");
  const [from, setFrom] = useState(query.from ?? "");
  const [to, setTo] = useState(query.to ?? today);
  const [err, setErr] = useState<string | null>(null);

  const apply = () => {
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) return setErr("시작일과 종료일을 모두 골라 주세요.");
    if (from > to) return setErr("시작일이 종료일보다 늦어요.");
    if (to > today) return setErr("종료일은 오늘까지 고를 수 있어요.");
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    if (days > 366) return setErr("기간은 최대 366일까지 볼 수 있어요.");
    setErr(null);
    onChange({ period: "custom", from, to });
  };

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="통계 기간" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {PERIODS.map((x) => (
          <Chip
            key={x.value}
            selected={query.period === x.value}
            className={chipActive(query.period === x.value)}
            onClick={() => {
              setOpen(false);
              onChange({ period: x.value });
            }}
          >
            {x.label}
          </Chip>
        ))}
        <Chip selected={query.period === "custom" || open} className={chipActive(query.period === "custom" || open)} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          사용자 지정
        </Chip>
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-sky-tint p-4">
          <label className="flex flex-col gap-1 text-caption text-fg-muted">
            시작일
            <Input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          </label>
          <label className="flex flex-col gap-1 text-caption text-fg-muted">
            종료일
            <Input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </label>
          <Button size="sm" onClick={apply}>
            적용
          </Button>
          {err && (
            <p role="alert" className="w-full text-caption text-error">
              {err}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

type Loaded = [
  Awaited<ReturnType<typeof statisticsApi.summary>>,
  Awaited<ReturnType<typeof statisticsApi.trades>>,
  Awaited<ReturnType<typeof statisticsApi.wallet>>,
  StatCategories,
  Awaited<ReturnType<typeof statisticsApi.community>>,
];

function StatsBody({ data }: { data: Loaded }) {
  const [summary, trades, wallet, categories, community] = data;
  const multiYear = trades.from.slice(0, 4) !== trades.to.slice(0, 4);
  const rangeText = `${trades.from.replaceAll("-", ".")} ~ ${trades.to.replaceAll("-", ".")}`;
  const nothing =
    summary.completedTrades === 0 && summary.earnedCoins === 0 && summary.spentCoins === 0 && summary.activeDays === 0 && community.likesReceived === 0;

  return (
    <>
      <p className="-mt-2 text-caption text-fg-muted">
        {rangeText} · KST 기준 · 시간·코인은 정산이 끝난 거래만 세요 (거래 확정 때 잠긴 코인·취소로 돌아온 코인은 제외)
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon={<Clock3 size={18} />} label="나눈 시간" value={formatMinutes(summary.providedMinutes)} />
        <Tile icon={<Sprout size={18} />} label="배운 시간" value={formatMinutes(summary.usedMinutes)} />
        <Tile icon={<Handshake size={18} />} label="완료한 교환" value={`${summary.completedTrades}건`} />
        <Tile icon={<Flame size={18} />} label="활동한 날" value={`${summary.activeDays}일`} sub={`연속 ${summary.currentStreak}일 · 최장 ${summary.longestStreak}일`} />
      </div>

      {nothing && (
        <Card padded={false} className="rounded-2xl!">
          <EmptyState
            icon={<Sprout size={24} />}
            title="이 기간에는 아직 기록된 성장이 없어요"
            description="재능을 나누거나 배우고, 커뮤니티와 챌린지에 참여하면 여기에 쌓여요."
            action={<Button href="/talents">재능 둘러보기</Button>}
          />
        </Card>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card className="rounded-2xl!">
          <SectionTitle icon={<Clock3 size={18} />} title="나누고 배운 시간" desc="정산 완료된 재능 교환 기준" />
          <MirrorBarChart
            points={trades.points.map((pt) => ({
              key: pt.key,
              label: bucketLabel(pt, trades.bucket, multiYear),
              title: bucketTitle(pt, trades.bucket),
              up: pt.providedMinutes,
              down: pt.usedMinutes,
            }))}
            upLabel="나눈 시간"
            downLabel="배운 시간"
            format={formatMinutes}
            axisFormat={(v) => (v >= 60 ? `${Math.round(v / 6) / 10}시간` : `${v}분`)}
            ariaLabel={`${rangeText} 나눈 시간 ${formatMinutes(trades.providedMinutes)}, 배운 시간 ${formatMinutes(trades.usedMinutes)}`}
            emptyText="이 기간에 정산이 끝난 교환이 없어요."
          />
        </Card>

        <Card className="rounded-2xl!">
          <SectionTitle icon={<Coins size={18} />} title="Time Coin 흐름" desc={`지금 사용 가능 ${wallet.availableBalance} TC · 잠김 ${wallet.lockedBalance} TC`} />
          <MirrorBarChart
            points={wallet.points.map((pt) => ({
              key: pt.key,
              label: bucketLabel(pt, wallet.bucket, multiYear),
              title: bucketTitle(pt, wallet.bucket),
              up: pt.earned,
              down: pt.spent,
            }))}
            upLabel="적립"
            downLabel="사용"
            format={(v) => `${v} TC`}
            ariaLabel={`${rangeText} 적립 ${wallet.earned} TC, 사용 ${wallet.spent} TC`}
            emptyText="이 기간에 정산된 코인이 없어요."
          />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card className="rounded-2xl!">
          <SectionTitle icon={<Award size={18} />} title="분야별 교환 시간" desc="어떤 분야에서 시간을 나누고 배웠는지" />
          <CategoryBars data={categories} />
        </Card>

        <Card className="rounded-2xl!">
          <SectionTitle icon={<MessageSquare size={18} />} title="커뮤니티 · 챌린지" desc="함께 성장한 기록" />
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MiniStat label="쓴 글" value={`${community.posts}개`} />
            <MiniStat label="댓글" value={`${community.comments}개`} />
            <MiniStat label="받은 좋아요" value={`${community.likesReceived}개`} />
            <MiniStat label="참여한 모임" value={`${community.groupsJoined}개`} />
            <MiniStat label="만든 모임" value={`${community.groupsCreated}개`} />
            <MiniStat label="참여 챌린지" value={`${community.challengesJoined}개`} />
            <MiniStat label="챌린지 인증" value={`${community.checkIns}회`} />
            <MiniStat label="목표 달성" value={`${community.challengeGoals}개`} />
          </dl>
        </Card>
      </div>

      <Card className="rounded-2xl!">
        <SectionTitle icon={<Award size={18} />} title="성장 배지" desc="가입 후 실제 기록으로 계산해요. 배지로 Time Coin이 지급되지는 않아요." />
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {summary.badges.map((b) => (
            <BadgeCard key={b.code} badge={b} />
          ))}
        </ul>
      </Card>
    </>
  );
}

function SectionTitle({ icon, title, desc }: { icon: ReactNode; title: string; desc?: string }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-point-soft text-point">{icon}</span>
      <div>
        <h2 className="text-h3">{title}</h2>
        {desc && <p className="mt-0.5 text-body-sm text-fg-muted">{desc}</p>}
      </div>
    </div>
  );
}

function Tile({ icon, label, value, sub }: { icon: ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-divider bg-surface p-4 shadow-[0_6px_18px_-12px_rgba(23,25,29,0.18)]">
      <p className="flex items-center gap-1.5 text-caption font-semibold text-fg-muted">
        <span className="flex size-7 items-center justify-center rounded-lg bg-point-soft text-point">{icon}</span>
        {label}
      </p>
      <p className="mt-1.5 text-h2 font-bold">{value}</p>
      {sub && <p className="mt-0.5 text-caption text-fg-muted">{sub}</p>}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-gray-50 px-3 py-2.5">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="mt-0.5 text-body-lg font-bold">{value}</dd>
    </div>
  );
}

/** 분야별 — 가로 막대 (나눈 시간 + 배운 시간을 이어 붙이고 2px 간격) */
function CategoryBars({ data }: { data: StatCategories }) {
  if (data.items.length === 0)
    return <div className="flex h-[140px] items-center justify-center rounded-md bg-gray-50 px-4 text-center text-body-sm text-fg-muted">이 기간에 정산이 끝난 교환이 없어요.</div>;
  const max = Math.max(...data.items.map((i) => i.providedMinutes + i.usedMinutes));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-caption text-fg-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: UP_COLOR }} aria-hidden />
          나눈 시간
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: DOWN_COLOR }} aria-hidden />
          배운 시간
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {data.items.map((i) => {
          const name = isCategory(i.category) ? categoryLabel(i.category) : i.category;
          const total = i.providedMinutes + i.usedMinutes;
          return (
            <li key={i.category}>
              <div className="mb-1 flex justify-between gap-2 text-body-sm">
                <span className="font-semibold">{name}</span>
                <span className="text-fg-muted">
                  {formatMinutes(total)} · {i.trades}건
                </span>
              </div>
              <div
                className="flex h-3 gap-[2px]"
                role="img"
                aria-label={`${name}: 나눈 시간 ${formatMinutes(i.providedMinutes)}, 배운 시간 ${formatMinutes(i.usedMinutes)}`}
                style={{ width: `${Math.max(4, (total / max) * 100)}%` }}
              >
                {i.providedMinutes > 0 && <span className="h-full rounded-[4px]" style={{ flex: i.providedMinutes, background: UP_COLOR }} />}
                {i.usedMinutes > 0 && <span className="h-full rounded-[4px]" style={{ flex: i.usedMinutes, background: DOWN_COLOR }} />}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function BadgeCard({ badge: b }: { badge: Badge }) {
  const pct = Math.min(100, Math.round((b.current / b.target) * 100));
  const fmt = (v: number) => (b.unit === "분" ? formatMinutes(v) : `${v}${b.unit}`);
  return (
    <li className={cx("flex gap-3 rounded-2xl border p-4", b.earned ? "border-point/30 bg-point-soft" : "border-divider bg-surface")}>
      <span className={cx("flex size-11 shrink-0 items-center justify-center rounded-full", b.earned ? "bg-[linear-gradient(135deg,#2347c2,#3867ed_55%,#5aa6f0)] text-white" : "bg-gray-100 text-gray-400")}>
        {b.earned ? <Award size={22} aria-hidden /> : <Lock size={18} aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-semibold">
          {b.label}
          <span className={cx("rounded-full px-2 text-caption", b.earned ? "bg-point text-white" : "bg-gray-100 text-fg-muted")}>{b.earned ? "획득" : "도전 중"}</span>
        </p>
        <p className="mt-0.5 text-caption text-fg-muted">{b.description}</p>
        {!b.earned && (
          <div className="mt-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${b.label} 진행률`}>
              <div className="h-full rounded-full bg-point" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1 text-caption text-fg-muted">
              {fmt(Math.min(b.current, b.target))} / {fmt(b.target)}
            </p>
          </div>
        )}
      </div>
    </li>
  );
}
