"use client";

import Link from "next/link";
import Image from "next/image";
import { BRAND } from "@/lib/brandImages";
import { useEffect, useRef, useState } from "react";
import { Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingRegion, Modal, Pagination } from "@/components/common";
import { getPopularKeywords, getTalentRegions, searchTalents } from "@/lib/api/talents";
import { useAsync } from "@/lib/useAsync";
import { cx } from "@/lib/format";
import { SORT_OPTIONS, countActiveFilters, hourLabel, resetFilters, type TalentQuery } from "@/lib/talentQuery";
import { CATEGORIES, categoryLabel } from "@/types";
import { useAuthStore } from "@/store/authStore";
import { useWallet } from "@/store/walletStore";
import { useLikeStore } from "@/store/likeStore";
import { ApiError } from "@/lib/api/client";
import { toast } from "@/store/toastStore";
import { FilterPanel } from "./FilterPanel";
import { TalentTile, TalentTileSkeleton } from "./TalentTile";
import { LAST_SEARCH_KEY, useTalentQuery } from "./useTalentQuery";

const GRID = "grid grid-cols-1 gap-x-6 gap-y-12 sm:grid-cols-2 xl:grid-cols-3";
const PAGE_SIZE = 9;

/**
 * PAGE 01. 재능 찾기 — 검색 조건은 모두 URL 쿼리와 동기화된다.
 * 상단: 옅은 하늘색 띠 + 큰 제목·검색창 / 카테고리 탭 / 왼쪽 필터 + 이미지 중심 결과 목록
 */
export function TalentSearchPage() {
  const { query, update, queryString } = useTalentQuery();
  const user = useAuthStore((s) => s.user);
  const wallet = useWallet(user?.id);
  const likedIds = useLikeStore((s) => s.ids);
  const toggleLike = useLikeStore((s) => s.toggle);
  const [filterOpen, setFilterOpen] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  // 검색창 입력값: URL 의 q 가 바뀌면(키워드 클릭·뒤로 가기) 따라서 갱신
  const [input, setInput] = useState(query.q);
  const [lastQ, setLastQ] = useState(query.q);
  if (lastQ !== query.q) {
    setLastQ(query.q);
    setInput(query.q);
  }

  // 로그인 + 서버 지갑을 받은 뒤에만 "내 코인 이내" 필터 사용 가능
  const maxCoin = user && wallet.ready ? wallet.available : undefined;
  const result = useAsync(() => searchTalents(query, { pageSize: PAGE_SIZE, maxCoin }), [queryString, query.affordable ? maxCoin : null]);
  const { data: regions } = useAsync(getTalentRegions, []);
  const { data: keywords } = useAsync(getPopularKeywords, []);

  // 상세 페이지의 '목록으로' 가 이 검색 조건으로 돌아올 수 있게 저장
  useEffect(() => {
    try {
      sessionStorage.setItem(LAST_SEARCH_KEY, queryString);
    } catch {
      /* 저장소 사용 불가 환경은 무시 */
    }
  }, [queryString]);

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    update({ q: input.trim() }, true);
  };

  const onToggleLike = async (id: string) => {
    if (!user) {
      toast.info("로그인 후 관심 재능을 저장할 수 있어요.");
      return;
    }
    try {
      toast.show((await toggleLike(id)) ? "관심 재능에 저장했어요." : "관심 재능에서 뺐어요.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "관심 재능을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  };

  const goPage = (page: number) => {
    update({ page });
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const activeCount = countActiveFilters(query);
  const providerName = query.provider ? result.data?.items[0]?.provider.nickname : undefined;

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
      {/* ── 상단: 제목 · 검색 · 추천 검색어 (옅은 하늘색 띠) ── */}
      <section aria-labelledby="search-title" className="relative overflow-hidden bg-sky-tint">
        {/* 오른쪽 사진 (넓은 화면에서만, STEP 18 — AI 예시 이미지, 장식). 검색창과 겹치지 않는 폭, 왼쪽 가장자리는 배경으로 사라진다 */}
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 hidden w-[32%] [mask-image:linear-gradient(to_right,transparent,#000_45%)] xl:block">
          <Image src={BRAND.aboutLearn.src} alt="" fill placeholder="blur" sizes="32vw" className="object-cover object-[60%_50%]" />
        </div>
        <div className="page-container relative pt-12 pb-10 md:pt-16 md:pb-12">
          <p className="text-pastel-gradient text-body-md font-bold">재능 찾기</p>
          <h1 id="search-title" className="mt-2 text-[clamp(1.875rem,4.2vw,3rem)] leading-[1.2] font-bold tracking-[-0.035em] text-fg">
            어떤 재능을 찾고 계신가요?
          </h1>

          <form role="search" aria-label="재능 검색" onSubmit={onSearch} className="mt-7 max-w-3xl">
            <div className="flex items-center gap-3 border-b-2 border-fg pb-2 transition-colors focus-within:border-point">
              <Search size={24} className="shrink-0 text-fg" aria-hidden />
              <input
                type="search"
                role="searchbox"
                aria-label="재능 검색어"
                value={input}
                onChange={(e) => {
                  const v = e.target.value;
                  setInput(v);
                  if (!v && query.q) update({ q: "" }); // 모두 지우면 검색어 조건도 해제
                }}
                placeholder="재능, 제공자, 키워드 검색"
                className="h-12 min-w-0 flex-1 bg-transparent text-[18px] font-medium text-fg outline-none placeholder:text-fg-muted md:text-[22px] [&::-webkit-search-cancel-button]:hidden"
              />
              {input && (
                <button
                  type="button"
                  onClick={() => {
                    setInput("");
                    if (query.q) update({ q: "" });
                  }}
                  aria-label="검색어 지우기"
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-white hover:text-fg"
                >
                  <X size={18} />
                </button>
              )}
              <Button type="submit" className="shrink-0 rounded-full px-6">
                검색
              </Button>
            </div>
          </form>

          {keywords && keywords.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-x-1 gap-y-1.5">
              <span className="mr-2 text-body-sm font-semibold text-fg">추천 검색어</span>
              {keywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => update({ q: kw }, true)}
                  aria-pressed={query.q === kw}
                  className={cx(
                    "rounded-full px-3 py-1 text-body-sm transition-colors",
                    query.q === kw ? "bg-fg font-semibold text-white" : "text-fg-secondary hover:bg-white hover:text-fg",
                  )}
                >
                  #{kw}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ── 카테고리 탭 ── */}
        <nav aria-label="카테고리" className="relative border-t border-[#dde9f5]">
          <div className="page-container flex gap-1.5 overflow-x-auto py-3 [scrollbar-width:none]">
            <CategoryTab selected={!query.category} onClick={() => update({ category: null })}>
              전체
            </CategoryTab>
            {CATEGORIES.map((c) => (
              <CategoryTab key={c.id} selected={query.category === c.id} onClick={() => update({ category: c.id })}>
                {c.label}
              </CategoryTab>
            ))}
          </div>
        </nav>
      </section>

      <div className="page-container grid grid-cols-1 items-start gap-8 pt-8 md:pt-10 lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-12">
        {/* ── PC 필터 사이드바 (테두리 없음) ── */}
        <aside aria-label="필터" className="hidden lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:block">
          <FilterPanel query={query} onChange={update} regions={regions ?? []} availableCoin={maxCoin} />
        </aside>

        <div ref={resultsRef} className="min-w-0 scroll-mt-[calc(var(--header-h)+16px)]">
          {/* ── 결과 툴바: 개수 · 필터 버튼 · 정렬 ── */}
          <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-divider pb-4">
            <p className="mr-auto text-body-md" aria-live="polite">
              {result.loading ? (
                <span className="text-fg-muted">검색 중…</span>
              ) : result.data ? (
                <>
                  <strong className="text-[18px] font-bold text-fg">{result.data.total}</strong>
                  <span className="text-fg-muted">개의 재능</span>
                </>
              ) : null}
            </p>
            <div role="group" aria-label="정렬" className="flex items-center">
              {SORT_OPTIONS.map((o, i) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={query.sort === o.value}
                  onClick={() => update({ sort: o.value })}
                  className={cx(
                    "relative px-2.5 py-1 text-body-sm transition-colors",
                    i > 0 && "before:absolute before:top-1/2 before:left-0 before:h-2.5 before:w-px before:-translate-y-1/2 before:bg-divider",
                    query.sort === o.value ? "font-bold text-fg" : "text-fg-muted hover:text-fg",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gray-100 px-3.5 text-body-sm font-semibold text-fg transition-colors hover:bg-gray-200 lg:hidden"
              onClick={() => setFilterOpen(true)}
              aria-label={`필터 열기${activeCount ? `, ${activeCount}개 적용 중` : ""}`}
            >
              <SlidersHorizontal size={16} aria-hidden />
              필터
              {activeCount > 0 && <span className="rounded-full bg-point px-1.5 text-[11px] leading-[18px] text-white">{activeCount}</span>}
            </button>
          </div>

          {query.sort === "rating" && (
            <p className="mb-4 rounded-sm bg-sky-tint px-3.5 py-2.5 text-body-sm text-info">아직 후기·평점 데이터가 없어 평점순 대신 최신순으로 보여드려요.</p>
          )}

          {/* ── 적용 중인 조건 ── */}
          <ActiveFilters query={query} providerName={providerName} onChange={update} />

          {/* ── 결과 ── */}
          {result.loading ? (
            <LoadingRegion label="재능을 검색하는 중">
              <div className={GRID}>
                {Array.from({ length: 6 }, (_, i) => (
                  <TalentTileSkeleton key={i} />
                ))}
              </div>
            </LoadingRegion>
          ) : result.error ? (
            <div className="rounded-md bg-gray-100">
              <ErrorState title="재능 목록을 불러오지 못했어요" onRetry={result.reload} />
            </div>
          ) : !result.data?.items.length ? (
            <NoResults query={query} keywords={keywords ?? []} onChange={update} />
          ) : (
            <>
              <ul className={GRID}>
                {result.data.items.map((t) => (
                  <li key={t.id} className="animate-fade-in">
                    <TalentTile talent={t} provider={t.provider} liked={!!user && likedIds.includes(t.id)} onToggleLike={onToggleLike} />
                  </li>
                ))}
              </ul>
              <Pagination className="mt-14" page={result.data.page} totalPages={result.data.totalPages} onChange={goPage} />
            </>
          )}
        </div>
      </div>

      {/* ── 태블릿·모바일 필터 (모바일은 하단 시트) ── */}
      <Modal
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="필터"
        footer={
          <>
            <Button variant="secondary" fullWidth onClick={() => update(resetFilters(query))} disabled={activeCount === 0}>
              초기화
            </Button>
            <Button fullWidth onClick={() => setFilterOpen(false)}>
              {result.loading ? "검색 중…" : `${result.data?.total ?? 0}개 재능 보기`}
            </Button>
          </>
        }
      >
        <FilterPanel query={query} onChange={update} regions={regions ?? []} availableCoin={maxCoin} className="[&>div:first-child]:hidden" />
      </Modal>
    </div>
  );
}

/** 카테고리 탭 — 선택되면 블루→스카이 그라데이션 알약 */
function CategoryTab({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cx(
        "h-10 shrink-0 rounded-full px-4.5 text-[15px] whitespace-nowrap transition-colors",
        selected ? "bg-tab-active font-bold text-white" : "font-medium text-fg-secondary hover:bg-white hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

/** 적용 중인 검색어·카테고리·필터를 칩으로 보여주고 하나씩 해제 */
function ActiveFilters({ query, providerName, onChange }: { query: TalentQuery; providerName?: string; onChange: (p: Partial<TalentQuery>) => void }) {
  const chips: { key: string; label: string; clear: Partial<TalentQuery> }[] = [];
  if (query.q) chips.push({ key: "q", label: `"${query.q}"`, clear: { q: "" } });
  if (query.category) chips.push({ key: "category", label: categoryLabel(query.category), clear: { category: null } });
  if (query.mode) chips.push({ key: "mode", label: query.mode === "online" ? "온라인" : "오프라인", clear: { mode: null } });
  if (query.region) chips.push({ key: "region", label: query.region, clear: { region: null } });
  query.hours.forEach((h) => chips.push({ key: `h${h}`, label: hourLabel(h), clear: { hours: query.hours.filter((x) => x !== h) } }));
  if (query.affordable) chips.push({ key: "affordable", label: "내 코인으로 이용 가능", clear: { affordable: false } });
  if (query.minRating) chips.push({ key: "rating", label: `★ ${query.minRating} 이상`, clear: { minRating: null } });
  if (query.provider) chips.push({ key: "provider", label: `제공자: ${providerName ?? "선택한 제공자"}`, clear: { provider: null } });
  if (!chips.length) return null;

  return (
    <div className="mb-6 flex flex-wrap items-center gap-1.5" aria-label="적용 중인 조건">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => onChange(c.clear)}
          aria-label={`${c.label} 조건 해제`}
          className="inline-flex h-8 items-center gap-1 rounded-full bg-point-soft pr-2 pl-3 text-body-sm font-semibold text-point-strong transition-colors hover:bg-[#dde6fd]"
        >
          {c.label}
          <X size={14} />
        </button>
      ))}
      <button
        type="button"
        onClick={() => onChange({ ...resetFilters(query), q: "", category: null })}
        className="ml-1 rounded-sm text-body-sm font-semibold text-fg-muted underline-offset-2 hover:text-fg hover:underline"
      >
        전체 해제
      </button>
    </div>
  );
}

/** 검색 결과 없음 — 원인(검색어 / 필터)에 맞는 안내와 해결 동작 제공 */
function NoResults({ query, keywords, onChange }: { query: TalentQuery; keywords: string[]; onChange: (p: Partial<TalentQuery>, push?: boolean) => void }) {
  const hasFilters = countActiveFilters(query) > 0 || !!query.category;
  return (
    <div className="rounded-md bg-gray-100 py-6">
      <EmptyState
        icon={<SearchX size={24} />}
        illustration="search"
        title={query.q ? `'${query.q}'에 맞는 재능이 없어요` : "조건에 맞는 재능이 없어요"}
        description={
          query.q && hasFilters
            ? "필터를 줄이거나 다른 검색어로 찾아보세요."
            : query.q
              ? "단어를 줄이거나 다른 검색어로 찾아보세요."
              : "필터 조건을 바꿔보세요."
        }
        action={
          <div className="flex flex-col items-center gap-4">
            <div className="flex gap-2">
              {hasFilters && (
                <Button variant="outline" onClick={() => onChange({ ...resetFilters(query), category: null })}>
                  필터 초기화
                </Button>
              )}
              {query.q && (
                <Button variant="secondary" onClick={() => onChange({ q: "" })}>
                  검색어 지우기
                </Button>
              )}
            </div>
            {query.q && keywords.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5">
                {keywords.map((kw) => (
                  <Link key={kw} href={`/talents?q=${encodeURIComponent(kw)}`} className="rounded-full bg-white px-3 py-1 text-body-sm text-fg-secondary hover:text-point-strong">
                    #{kw}
                  </Link>
                ))}
              </div>
            )}
          </div>
        }
      />
    </div>
  );
}
