"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, Coins } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Input, LoadingRegion, Pagination, Skeleton } from "@/components/common";
import { ApiError } from "@/lib/api/client";
import { LEDGER_FILTERS, walletApi, type LedgerFilter } from "@/lib/api/wallet";
import { useAsync } from "@/lib/useAsync";
import { cx } from "@/lib/format";
import { LedgerRow } from "./LedgerRow";

const PAGE_SIZE = 20;

/** /my/coin/history — 전체 코인 내역 (유형·기간 필터, 페이지) */
export function CoinHistory() {
  const [type, setType] = useState<LedgerFilter | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const badRange = from !== "" && to !== "" && from > to;
  const list = useAsync(
    () => (badRange ? Promise.reject(new ApiError(400, "시작일이 종료일보다 늦어요.")) : walletApi.history({ type: type || undefined, from, to, page, pageSize: PAGE_SIZE })),
    [type, from, to, page, badRange],
  );
  const filtered = type !== "" || from !== "" || to !== "";

  const reset = () => {
    setType("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  return (
    <div>
      <Link href="/my/coin" className="mb-3 inline-flex items-center gap-1 text-body-sm font-semibold text-fg-muted hover:text-fg">
        <ChevronLeft size={16} aria-hidden />
        Time Coin
      </Link>
      <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">코인 내역</h1>
      <p className="mt-1.5 mb-6 text-body-sm text-fg-muted">적립·사용·LOCK·반환 기록을 서버 원장 그대로 보여줘요. 각 줄의 잔액은 그 시점의 사용 가능·잠금 코인이에요.</p>

      <Card className="mb-4 flex flex-col gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="내역 유형">
          {LEDGER_FILTERS.map((f) => (
            <button
              type="button"
              key={f.value || "all"}
              aria-pressed={type === f.value}
              onClick={() => {
                setType(f.value);
                setPage(1);
              }}
              className={cx(
                "h-9 shrink-0 rounded-full px-4 text-body-sm font-semibold transition-colors",
                type === f.value ? "bg-tab-active text-white" : "bg-gray-100 text-fg-secondary hover:bg-gray-200",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Input
            type="date"
            label="시작일"
            value={from}
            max={to || undefined}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            className="w-40"
          />
          <Input
            type="date"
            label="종료일"
            value={to}
            min={from || undefined}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            className="w-40"
          />
          {filtered && (
            <Button variant="ghost" size="sm" onClick={reset}>
              조건 초기화
            </Button>
          )}
        </div>
        {badRange && (
          <p role="alert" className="text-body-sm text-error">
            시작일이 종료일보다 늦어요.
          </p>
        )}
      </Card>

      <Card>
        {list.loading ? (
          <LoadingRegion label="내역을 불러오는 중">
            <Skeleton className="h-72 w-full" />
          </LoadingRegion>
        ) : badRange ? (
          <EmptyState title="기간을 다시 선택해 주세요" />
        ) : list.error || !list.data ? (
          <ErrorState title="내역을 불러오지 못했어요" onRetry={list.reload} />
        ) : list.data.items.length === 0 ? (
          filtered ? (
            <EmptyState icon={<Coins size={24} />} title="조건에 맞는 내역이 없어요" action={<Button variant="outline" onClick={reset}>조건 초기화</Button>} />
          ) : (
            <EmptyState icon={<Coins size={24} />} title="아직 Time Coin 거래 내역이 없어요." action={<Button href="/talents">재능 찾아보기</Button>} />
          )
        ) : (
          <>
            <p className="text-caption font-semibold text-fg-secondary">총 {list.data.total}건</p>
            <ul className="divide-y divide-divider">
              {list.data.items.map((e) => (
                <LedgerRow key={e.id} entry={e} />
              ))}
            </ul>
            <Pagination className="mt-4" page={list.data.page} totalPages={list.data.totalPages} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
