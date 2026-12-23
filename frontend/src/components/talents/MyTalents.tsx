"use client";

import Link from "next/link";
import { useState } from "react";
import { Eye, EyeOff, Inbox, Pencil, Plus, Sparkles } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingRegion, Skeleton, Tabs } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { getMyTalents, setTalentStatus } from "@/lib/api/talents";
import { ApiError } from "@/lib/api/client";
import { formatKstDateTime } from "@/lib/booking/policy";
import { useRefreshable } from "@/lib/useRefreshable";
import { cx } from "@/lib/format";
import { toast } from "@/store/toastStore";
import { TRADE_MODE_LABEL, categoryLabel, } from "@/types";

type Filter = "all" | "ACTIVE" | "INACTIVE";

/**
 * /my/talents — 내가 나누는 재능 (STEP 10)
 * - 전체 / 공개 / 비공개 탭, 공개 ↔ 비공개 전환 (PATCH /talents/:id/status)
 * - 비공개로 바꿔도 진행 중인 거래와 이력은 그대로 유지되고 새 신청만 막힌다 (서버 정책)
 * - 조회수는 서버에 집계하지 않으므로 표시하지 않고, 받은 신청 수만 보여 준다
 */
export function MyTalents() {
  const list = useRefreshable(getMyTalents, []);
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const all = list.data ?? [];
  const active = all.filter((t) => t.status === "ACTIVE");
  const inactive = all.filter((t) => t.status !== "ACTIVE");
  const shown = filter === "all" ? all : filter === "ACTIVE" ? active : inactive;
  const totalRequests = all.reduce((s, t) => s + (t.bookingCount ?? 0), 0);

  const toggle = async (t: (typeof all)[number]) => {
    const next = t.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setBusyId(t.id);
    try {
      await setTalentStatus(t.id, next);
      toast.success(next === "ACTIVE" ? "재능을 다시 공개했어요." : "재능을 비공개로 바꿨어요. 진행 중인 거래는 그대로 이어져요.");
      list.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "상태를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">내가 나누는 재능</h1>
          <p className="mt-1 text-body-sm text-fg-muted">등록한 재능을 관리하고 받은 신청을 확인하세요.</p>
        </div>
        <Button href="/my/trades?tab=received" variant="outline" leftIcon={<Inbox size={16} />}>
          받은 신청
        </Button>
        <Button href="/talents/new" leftIcon={<Plus size={16} />}>
          재능 등록
        </Button>
      </div>

      {list.loading ? (
        <LoadingRegion label="내 재능을 불러오는 중">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-20 w-full rounded-lg" />
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-28 w-full rounded-lg" />
            ))}
          </div>
        </LoadingRegion>
      ) : list.error || !list.data ? (
        <Card>
          <ErrorState title="내 재능을 불러오지 못했어요" onRetry={list.reload} />
        </Card>
      ) : all.length === 0 ? (
        <Card>
          <EmptyState icon={<Sparkles size={24} />} title="아직 등록한 재능이 없어요" description="1시간의 재능이 누군가에게는 큰 도움이 돼요." action={<Button href="/talents/new">첫 재능 등록하기</Button>} />
        </Card>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="등록한 재능" value={`${all.length}개`} />
            <Stat label="공개 중" value={`${active.length}개`} />
            <Stat label="비공개" value={`${inactive.length}개`} />
            <Stat label="받은 신청 (누적)" value={`${totalRequests}건`} />
          </dl>

          <Tabs<Filter>
            ariaLabel="재능 공개 상태"
            value={filter}
            onChange={setFilter}
            items={[
              { value: "all", label: "전체", count: all.length },
              { value: "ACTIVE", label: "공개", count: active.length },
              { value: "INACTIVE", label: "비공개", count: inactive.length },
            ]}
          />

          {shown.length === 0 ? (
            <Card>
              <EmptyState icon={<EyeOff size={24} />} title={filter === "ACTIVE" ? "공개 중인 재능이 없어요" : "비공개 재능이 없어요"} />
            </Card>
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((t) => {
                const isActive = t.status === "ACTIVE";
                return (
                  <li key={t.id} className={cx("flex gap-4 rounded-2xl border border-divider bg-surface p-4 transition-shadow hover:shadow-[0_6px_24px_rgb(23_25_29/0.06)]", !isActive && "bg-surface-muted")}>
                    <TalentImage
                      src={t.imageUrl}
                      category={t.category}
                      className={cx("bg-pastel! aspect-[16/10] w-24 shrink-0 rounded-md md:w-36", !isActive && "opacity-60 grayscale")}
                      iconClassName="size-8"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={isActive ? "success" : "neutral"} dot>
                          {isActive ? "공개 중" : "비공개"}
                        </Badge>
                        <Badge>{categoryLabel(t.category)}</Badge>
                        <Badge tone="info">{TRADE_MODE_LABEL[t.mode]}</Badge>
                      </div>
                      <Link href={`/talents/${t.id}`} className="truncate font-semibold hover:underline">
                        {t.title}
                      </Link>
                      <p className="text-body-sm text-fg-muted">
                        {t.hours}시간 · {t.requiredTimeCoin} TC · 받은 신청 {t.bookingCount}건 · 등록 {formatKstDateTime(t.createdAt)}
                      </p>
                      {!isActive && <p className="text-caption text-fg-muted">새 신청을 받지 않아요. 이미 진행 중인 거래는 그대로 이어져요.</p>}
                      <div className="mt-auto flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={isActive ? <EyeOff size={14} /> : <Eye size={14} />}
                          loading={busyId === t.id}
                          disabled={busyId !== null && busyId !== t.id}
                          onClick={() => void toggle(t)}
                        >
                          {isActive ? "비공개로 전환" : "다시 공개"}
                        </Button>
                        {isActive && (
                          <Button href={`/talents/${t.id}/edit`} size="sm" variant="outline" leftIcon={<Pencil size={14} />}>
                            수정
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-divider bg-surface px-4 py-3">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="mt-0.5 text-[18px] font-bold">{value}</dd>
    </div>
  );
}
