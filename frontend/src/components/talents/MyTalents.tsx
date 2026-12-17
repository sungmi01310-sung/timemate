"use client";

import Link from "next/link";
import { Pencil, Plus, Sparkles } from "lucide-react";
import { Badge, Button, EmptyState, ErrorState, LoadingRegion, Skeleton } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { getMyTalents } from "@/lib/api/talents";
import { formatKstDateTime } from "@/lib/booking/policy";
import { useAsync } from "@/lib/useAsync";
import { TRADE_MODE_LABEL, categoryLabel } from "@/types";

/** 내 재능 목록 (비활성 포함) — GET /api/members/me/talents */
export function MyTalents() {
  const list = useAsync(getMyTalents, []);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-h1">내 재능</h1>
          <p className="mt-1 text-body-sm text-fg-muted">등록한 재능을 수정하거나 받은 신청을 확인하세요.</p>
        </div>
        <Button href="/my/trades?box=received" variant="outline">
          받은 신청
        </Button>
        <Button href="/talents/new" leftIcon={<Plus size={16} />}>
          재능 등록
        </Button>
      </div>

      {list.loading ? (
        <LoadingRegion label="내 재능을 불러오는 중">
          <div className="flex flex-col gap-3">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-28 w-full rounded-lg" />
            ))}
          </div>
        </LoadingRegion>
      ) : list.error ? (
        <div className="rounded-lg border border-divider bg-surface">
          <ErrorState title="내 재능을 불러오지 못했어요" onRetry={list.reload} />
        </div>
      ) : !list.data?.length ? (
        <div className="rounded-lg border border-divider bg-surface">
          <EmptyState icon={<Sparkles size={24} />} title="아직 등록한 재능이 없어요" description="1시간의 재능이 누군가에게는 큰 도움이 돼요." action={<Button href="/talents/new">첫 재능 등록하기</Button>} />
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((t) => (
            <li key={t.id} className="flex gap-4 rounded-lg border border-divider bg-surface p-4">
              <TalentImage src={t.imageUrl} category={t.category} className="aspect-[16/10] w-24 shrink-0 rounded-md md:w-36" iconClassName="size-8" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone={t.status === "ACTIVE" ? "success" : "neutral"}>{t.status === "ACTIVE" ? "공개 중" : "비활성"}</Badge>
                  <Badge>{categoryLabel(t.category)}</Badge>
                  <Badge tone="info">{TRADE_MODE_LABEL[t.mode]}</Badge>
                </div>
                <Link href={`/talents/${t.id}`} className="truncate font-semibold hover:underline">
                  {t.title}
                </Link>
                <p className="text-body-sm text-fg-muted">
                  {t.hours}시간 · {t.requiredTimeCoin} TC · 받은 신청 {t.bookingCount}건 · 등록 {formatKstDateTime(t.createdAt)}
                </p>
                {t.status === "ACTIVE" && (
                  <div className="mt-auto flex justify-end">
                    <Button href={`/talents/${t.id}/edit`} size="sm" variant="outline" leftIcon={<Pencil size={14} />}>
                      수정
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
