"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Users } from "lucide-react";
import { Button, Chip, EmptyState, ErrorState, LoadingRegion, Pagination, SearchInput, Skeleton, Tabs } from "@/components/common";
import { getGroups } from "@/lib/community/groups";
import { useAsync } from "@/lib/useAsync";
import { CATEGORIES, type CategoryId } from "@/types";
import { useAuthStore } from "@/store/authStore";
import { ListHero, chipActive } from "./ListHero";
import { BRAND } from "@/lib/brandImages";
import { GroupCard } from "./GroupCard";

/** 모임 목록 — 조건은 URL 쿼리 (category / status / q / page) */
export function GroupListPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  const query = useMemo(() => {
    const c = sp.get("category");
    const page = Number(sp.get("page"));
    return {
      category: CATEGORIES.some((x) => x.id === c) ? (c as CategoryId) : null,
      status: sp.get("status") === "all" ? ("all" as const) : ("recruiting" as const),
      q: (sp.get("q") ?? "").slice(0, 50),
      page: Number.isInteger(page) && page > 1 ? page : 1,
    };
  }, [sp]);
  const key = JSON.stringify(query);

  const update = (patch: Partial<typeof query>) => {
    const next = { ...query, page: 1, ...patch };
    const s = new URLSearchParams();
    if (next.category) s.set("category", next.category);
    if (next.status === "all") s.set("status", "all");
    if (next.q) s.set("q", next.q);
    if (next.page > 1) s.set("page", String(next.page));
    router.replace(s.size ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  // 검색어 debounce
  const [input, setInput] = useState(query.q);
  const [lastQ, setLastQ] = useState(query.q);
  if (lastQ !== query.q) {
    setLastQ(query.q);
    setInput(query.q);
  }
  useEffect(() => {
    const v = input.trim();
    if (v === query.q) return;
    const t = setTimeout(() => {
      const s = new URLSearchParams(sp.toString());
      if (v) s.set("q", v);
      else s.delete("q");
      s.delete("page");
      router.replace(s.size ? `${pathname}?${s}` : pathname, { scroll: false });
    }, 400);
    return () => clearTimeout(t);
  }, [input, query.q, sp, pathname, router]);

  const groups = useAsync(() => getGroups({ ...query, pageSize: 9 }), [key]);
  const createHref = loggedIn ? "/community/groups/new" : `/login?next=${encodeURIComponent("/community/groups/new")}`;

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
      <ListHero
        title="혼자보다 함께, 더 멀리 성장해요."
        image={BRAND.groupHero}
        desc="관심사가 비슷한 메이트를 만나 새로운 배움을 시작해 보세요."
        action={
          <Button href={createHref} leftIcon={<Plus size={18} />}>
            모임 만들기
          </Button>
        }
      />

      <div className="page-container pt-8 md:pt-10">
      <div className="mb-8 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            variant="pill"
            ariaLabel="모집 상태"
            items={[
              { value: "recruiting", label: "모집 중" },
              { value: "all", label: "전체" },
            ]}
            value={query.status}
            onChange={(status) => update({ status })}
          />
          <div className="w-full sm:ml-auto sm:w-72">
            <SearchInput aria-label="모임 검색" value={input} onValueChange={setInput} placeholder="모임 이름, 소개로 검색" maxLength={50} />
          </div>
        </div>
        <nav aria-label="모임 카테고리" className="-mx-(--gutter) flex gap-2 overflow-x-auto px-(--gutter) pb-1 [scrollbar-width:none]">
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

      {groups.loading ? (
        <LoadingRegion label="모임을 불러오는 중">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-80 rounded-2xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : groups.error ? (
        <div className="rounded-2xl bg-gray-50">
          <ErrorState title="모임을 불러오지 못했어요" onRetry={groups.reload} />
        </div>
      ) : !groups.data?.items.length ? (
        <div className="rounded-2xl bg-gray-50">
          <EmptyState
            icon={<Users size={24} />}
            title={query.status === "recruiting" ? "지금 모집 중인 모임이 없어요" : "조건에 맞는 모임이 없어요"}
            description="직접 모임을 만들어 메이트를 모아 보세요."
            action={<Button href={createHref}>모임 만들기</Button>}
          />
        </div>
      ) : (
        <>
          <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {groups.data.items.map((g) => (
              <li key={g.id}>
                <GroupCard g={g} />
              </li>
            ))}
          </ul>
          <Pagination className="mt-8" page={groups.data.page} totalPages={groups.data.totalPages} onChange={(page) => update({ page })} />
        </>
      )}
      </div>
    </div>
  );
}
