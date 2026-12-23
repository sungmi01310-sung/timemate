"use client";

import { useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Clock3, Coins, Handshake, ShieldCheck } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, LoadingRegion, Skeleton, Tabs } from "@/components/common";
import { walletApi, type StatisticsRange } from "@/lib/api/wallet";
import { useRefreshable } from "@/lib/useRefreshable";
import { useMyRealtime } from "@/lib/my/realtime";
import { useAuthStore } from "@/store/authStore";
import { useWallet } from "@/store/walletStore";
import { CoinFlowChart } from "./CoinFlowChart";
import { LedgerRow } from "./LedgerRow";
import { WalletHero } from "./WalletHero";

const RANGES: { value: StatisticsRange; label: string }[] = [
  { value: "7d", label: "7일" },
  { value: "30d", label: "30일" },
  { value: "90d", label: "3개월" },
];

const hours = (min: number) => (min % 60 ? `${(min / 60).toFixed(1)}시간` : `${min / 60}시간`);

/**
 * /my/coin — 내 Time Coin
 * 모든 숫자는 Wallet API 응답 그대로. 실패하면 0 대신 오류 상태를 보여준다.
 */
export function CoinDashboard() {
  const user = useAuthStore((s) => s.user);
  const wallet = useWallet(user?.id);
  const [range, setRange] = useState<StatisticsRange>("30d");
  const summary = useRefreshable(() => walletApi.summary(), [user?.id]);
  const stats = useRefreshable(() => walletApi.statistics(range), [user?.id, range]);
  const recent = useRefreshable(() => walletApi.history({ pageSize: 5 }), [user?.id]);
  // 거래 확정·정산·취소로 코인이 바뀌면(서버 이벤트) 요약·통계·최근 내역을 다시 조회한다. 지갑 카드는 walletStore 가 갱신
  useMyRealtime(() => {
    summary.refresh();
    stats.refresh();
    recent.refresh();
  }, ["wallet:updated", "trade:updated"]);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-caption font-bold tracking-[0.14em] text-point uppercase">Wallet</p>
        <h1 className="mt-1 text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">Time Coin</h1>
        <p className="mt-1.5 text-body-sm text-fg-muted">재능을 1시간 나누면 1 TC 가 쌓이고, 1 TC 로 다른 회원의 재능을 1시간 이용할 수 있어요.</p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {wallet.error ? (
          <Card>
            <ErrorState title="지갑 정보를 불러오지 못했어요" onRetry={() => void wallet.refresh()} />
          </Card>
        ) : (
          <WalletHero balance={wallet.balance} available={wallet.available} locked={wallet.locked} ready={wallet.ready} />
        )}

        <Card className="flex flex-col">
          <h2 className="mb-3 text-h3">이번 달 요약</h2>
          {summary.loading ? (
            <Skeleton className="h-36 w-full" />
          ) : summary.error || !summary.data ? (
            <ErrorState title="요약을 불러오지 못했어요" onRetry={summary.reload} />
          ) : (
            <dl className="grid flex-1 grid-cols-2 gap-2">
              <Stat icon={<ArrowDownLeft size={15} />} tone="earn" label={`${Number(summary.data.month.slice(5))}월 적립`} value={`+${summary.data.monthEarned} TC`} />
              <Stat icon={<ArrowUpRight size={15} />} tone="spend" label={`${Number(summary.data.month.slice(5))}월 사용`} value={`${summary.data.monthSpent} TC`} />
              <Stat icon={<Handshake size={15} />} label="누적 제공 시간" value={hours(summary.data.providedMinutes)} />
              <Stat icon={<Clock3 size={15} />} label="누적 이용 시간" value={hours(summary.data.usedMinutes)} />
              <Stat icon={<ShieldCheck size={15} />} label="진행 중인 거래" value={`${summary.data.activeTrades}건`} href="/my/trades" wide />
            </dl>
          )}
        </Card>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-h3">적립·사용 흐름</h2>
          <Tabs ariaLabel="기간" value={range} onChange={setRange} items={RANGES} />
        </div>
        {stats.loading ? (
          <LoadingRegion label="통계를 불러오는 중">
            <Skeleton className="h-56 w-full" />
          </LoadingRegion>
        ) : stats.error || !stats.data ? (
          <ErrorState title="통계를 불러오지 못했어요" onRetry={stats.reload} />
        ) : (
          <CoinFlowChart data={stats.data} />
        )}
      </Card>

      <Card>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-h3">최근 내역</h2>
          <Button size="sm" variant="ghost" href="/my/coin/history">
            전체 보기
            <ChevronRight size={16} />
          </Button>
        </div>
        {recent.loading ? (
          <Skeleton className="h-40 w-full" />
        ) : recent.error || !recent.data ? (
          <ErrorState title="내역을 불러오지 못했어요" onRetry={recent.reload} />
        ) : recent.data.items.length === 0 ? (
          <EmptyState icon={<Coins size={24} />} title="아직 Time Coin 거래 내역이 없어요." action={<Button href="/talents">재능 찾아보기</Button>} />
        ) : (
          <ul className="divide-y divide-divider">
            {recent.data.items.map((e) => (
              <LedgerRow key={e.id} entry={e} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const STAT_TONE = { earn: "bg-point-soft text-point-strong", spend: "bg-gray-200 text-fg-secondary", plain: "bg-sky-tint text-sub-strong" } as const;

function Stat({ icon, tone = "plain", label, value, href, wide }: { icon: ReactNode; tone?: keyof typeof STAT_TONE; label: string; value: string; href?: string; wide?: boolean }) {
  const body = (
    <>
      <dt className="flex items-center gap-1.5 text-caption text-fg-muted">
        <span className={`flex size-6 items-center justify-center rounded-full ${STAT_TONE[tone]}`} aria-hidden>
          {icon}
        </span>
        {label}
      </dt>
      <dd className="mt-1.5 text-[1.1875rem] font-bold tracking-tight">{value}</dd>
    </>
  );
  const cls = `rounded-xl bg-gray-100 px-4 py-3.5 ${wide ? "col-span-2" : ""}`;
  return href ? (
    <a href={href} className={`${cls} block transition-colors hover:bg-surface-hover`}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}
