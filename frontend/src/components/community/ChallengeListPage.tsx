"use client";

import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Flag, Plus } from "lucide-react";
import { Button, Chip, EmptyState, ErrorState, LoadingRegion, Pagination, Skeleton, Tabs } from "@/components/common";
import { getChallenges } from "@/lib/community/challenges";
import { useAsync } from "@/lib/useAsync";
import { CATEGORIES, type CategoryId } from "@/types";
import { useAuthStore } from "@/store/authStore";
import { ListHero, chipActive } from "./ListHero";
import { BRAND } from "@/lib/brandImages";
import { ChallengeCard } from "./ChallengeCard";

const STATUS_TABS = [
  { value: "active", label: "참여 가능" },
  { value: "ongoing", label: "진행 중" },
  { value: "upcoming", label: "시작 전" },
  { value: "ended", label: "종료" },
] as const;
type StatusTab = (typeof STATUS_TABS)[number]["value"];

/** 챌린지 목록 — 조건은 URL 쿼리 */
export function ChallengeListPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  const query = useMemo(() => {
    const c = sp.get("category");
    const st = sp.get("status");
    const page = Number(sp.get("page"));
    return {
      category: CATEGORIES.some((x) => x.id === c) ? (c as CategoryId) : null,
      status: (STATUS_TABS.some((t) => t.value === st) ? st : "active") as StatusTab,
      page: Number.isInteger(page) && page > 1 ? page : 1,
    };
  }, [sp]);

  const update = (patch: Partial<typeof query>) => {
    const next = { ...query, page: 1, ...patch };
    const s = new URLSearchParams();
    if (next.category) s.set("category", next.category);
    if (next.status !== "active") s.set("status", next.status);
    if (next.page > 1) s.set("page", String(next.page));
    router.replace(s.size ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const list = useAsync(() => getChallenges({ ...query, pageSize: 9 }), [JSON.stringify(query)]);
  const createHref = loggedIn ? "/community/challenges/new" : `/login?next=${encodeURIComponent("/community/challenges/new")}`;

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
      <ListHero
        title="작은 실천이 만드는 큰 변화."
        image={BRAND.challengeHero}
        desc="매일의 성장을 기록하고 메이트들과 함께 목표를 달성해 보세요."
        action={
          <Button href={createHref} leftIcon={<Plus size={18} />}>
            챌린지 만들기
          </Button>
        }
      />

      <div className="page-container pt-8 md:pt-10">
      <div className="mb-8 flex flex-col gap-4">
        <Tabs<StatusTab> variant="pill" ariaLabel="챌린지 상태" items={STATUS_TABS.map((t) => ({ value: t.value, label: t.label }))} value={query.status} onChange={(status) => update({ status })} />
        <nav aria-label="챌린지 카테고리" className="-mx-(--gutter) flex gap-2 overflow-x-auto px-(--gutter) pb-1 [scrollbar-width:none]">
          <Chip selected={!query.category} className={chipActive(!query.category)} onClick={() => update({ category: null })}>
            전체
          </Chip>
          {CATEGORIES.map((c) => (
            <Chip key={c.id} selected={query.category === c.id} className={chipActive(query.category === c.id)} onClick={() => update({ category: c.id })}>
              {c.label}
            </Chip>
          ))}
        </nav>
      </div>

      {list.loading ? (
        <LoadingRegion label="챌린지를 불러오는 중">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-72 rounded-2xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : list.error ? (
        <div className="rounded-2xl bg-gray-50">
          <ErrorState title="챌린지를 불러오지 못했어요" onRetry={list.reload} />
        </div>
      ) : !list.data?.items.length ? (
        <div className="rounded-2xl bg-gray-50">
          <EmptyState icon={<Flag size={24} />} title="조건에 맞는 챌린지가 없어요" description="직접 챌린지를 만들어 메이트와 함께해 보세요." action={<Button href={createHref}>챌린지 만들기</Button>} />
        </div>
      ) : (
        <>
          <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {list.data.items.map((c) => (
              <li key={c.id}>
                <ChallengeCard c={c} />
              </li>
            ))}
          </ul>
          <Pagination className="mt-8" page={list.data.page} totalPages={list.data.totalPages} onChange={(page) => update({ page })} />
        </>
      )}
      </div>
    </div>
  );
}
