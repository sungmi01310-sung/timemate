"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessagesSquare, PenLine, SearchX, Users, X } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingRegion, Pagination, SearchInput, Select, Skeleton, Tabs } from "@/components/common";
import { PostCard } from "@/components/domain";
import { getPosts } from "@/lib/api/community";
import { useAsync } from "@/lib/useAsync";
import { FEED_PERIODS, FEED_SORTS, type FeedPeriod, type FeedSort } from "@/lib/community/query";
import { postCategoryLabel, POST_CATEGORIES, type PostSummary } from "@/lib/community/types";
import { usePostReactions } from "./usePostReactions";
import { CommunityNav } from "./CommunityNav";
import { CommunityAside } from "./CommunityAside";
import { useFeedQuery } from "./useFeedQuery";
import { useWriteHref } from "./useWriteHref";

const PAGE_SIZE = 10;
const DEBOUNCE_MS = 400;

/** 커뮤니티 메인 — Hero + (카테고리 | 피드 | 인기·추천) 3단 */
export function CommunityHome() {
  const { query, update, queryString } = useFeedQuery();
  const router = useRouter();
  const writeHref = useWriteHref();
  const feedRef = useRef<HTMLDivElement>(null);

  // 검색어 입력값 — 입력이 멈추면(debounce) URL 에 반영. URL 이 바뀌면(뒤로 가기·태그 클릭) 입력값도 따라감
  const [input, setInput] = useState(query.q);
  const [lastQ, setLastQ] = useState(query.q);
  if (lastQ !== query.q) {
    setLastQ(query.q);
    setInput(query.q);
  }
  const trimmed = input.trim();
  const tooShort = trimmed.length === 1;
  useEffect(() => {
    if (trimmed === query.q || tooShort) return;
    const t = setTimeout(() => update({ q: trimmed }), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [trimmed, tooShort, query.q, update]);

  const feed = useAsync(() => getPosts(query, PAGE_SIZE), [queryString]);
  // 좋아요·북마크 Optimistic Update 결과 (글 id 별로 서버 응답 위에 덮어씀)
  // 조건(URL)이 바뀌어 목록을 다시 받으면 덮어쓴 값은 버린다
  const [patchState, setPatchState] = useState<{ key: string; v: Record<number, Partial<PostSummary>> }>({ key: queryString, v: {} });
  const patches = patchState.key === queryString ? patchState.v : {};
  const onPatch = useCallback(
    (id: number, v: Partial<PostSummary>) =>
      setPatchState((s) => {
        const cur = s.key === queryString ? s.v : {};
        return { key: queryString, v: { ...cur, [id]: { ...cur[id], ...v } } };
      }),
    [queryString],
  );
  const { toggleLike, toggleBookmark, busy } = usePostReactions(onPatch);

  const goPage = (page: number) => {
    update({ page });
    feedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const heading = query.category ? postCategoryLabel(query.category) : "전체 글";
  const desc = query.category ? POST_CATEGORIES.find((c) => c.id === query.category)?.desc : "메이트들의 최신 이야기";
  const filtered = !!(query.q || query.tag || query.period !== "all");

  return (
    <div className="page-container">
      {/* ── Hero ── */}
      <section aria-labelledby="community-hero" className="mb-6 overflow-hidden rounded-xl bg-navy px-6 py-8 text-white md:mb-8 md:px-10 md:py-12">
        <h1 id="community-hero" className="text-h1 text-balance">
          함께 나누고, 함께 성장하는 우리.
        </h1>
        <p className="mt-2 max-w-xl text-white/80 text-pretty">새로운 배움과 경험을 공유하고 나와 같은 관심사를 가진 메이트를 만나보세요.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button href={writeHref} variant="accent" leftIcon={<MessagesSquare size={18} />}>
            이야기 나누기
          </Button>
          <Button href="/community/groups" variant="outline" leftIcon={<Users size={18} />} className="border-white/40 bg-transparent text-white hover:border-white hover:bg-white/10">
            모임 둘러보기
          </Button>
        </div>
      </section>

      {/* 태블릿·모바일: 가로 스크롤 카테고리 */}
      <div className="mb-4 lg:hidden">
        <CommunityNav variant="chips" category={query.category} onSelect={(c) => update({ category: c }, true)} />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[minmax(0,1fr)_260px] lg:grid-cols-[200px_minmax(0,1fr)_280px] lg:gap-8">
        {/* ── 좌측 카테고리 (PC) ── */}
        <aside className="hidden lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:block">
          <CommunityNav variant="side" category={query.category} onSelect={(c) => update({ category: c }, true)} />
        </aside>

        {/* ── 중앙 피드 ── */}
        <section ref={feedRef} aria-labelledby="feed-title" className="min-w-0 scroll-mt-[calc(var(--header-h)+16px)]">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="feed-title" className="text-h3">
                {heading}
              </h2>
              <p className="text-body-sm text-fg-muted">{desc}</p>
            </div>
            <Button href={writeHref} size="sm" leftIcon={<PenLine size={16} />}>
              글쓰기
            </Button>
          </div>

          <form role="search" aria-label="게시글 검색" onSubmit={(e) => (e.preventDefault(), !tooShort && update({ q: trimmed }))} className="mb-3">
            <SearchInput
              aria-label="게시글 검색어"
              value={input}
              onValueChange={setInput}
              placeholder="제목, 내용, 닉네임, #태그로 검색"
              maxLength={50}
              hint={tooShort ? "검색어는 2자 이상 입력해 주세요." : undefined}
            />
          </form>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Tabs<FeedSort>
              variant="pill"
              ariaLabel="정렬"
              items={FEED_SORTS.map((s) => ({ value: s.value, label: s.label }))}
              value={query.sort}
              onChange={(sort) => update({ sort })}
            />
            <div className="ml-auto w-36">
              <Select
                aria-label="기간"
                size="sm"
                value={query.period}
                onChange={(e) => update({ period: e.target.value as FeedPeriod })}
                options={FEED_PERIODS.map((p) => ({ value: p.value, label: p.label }))}
              />
            </div>
          </div>

          {(query.tag || query.q) && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5" aria-label="적용 중인 조건">
              {query.q && <FilterChip label={`"${query.q}"`} onClear={() => update({ q: "" })} />}
              {query.tag && <FilterChip label={`#${query.tag}`} onClear={() => update({ tag: null })} />}
            </div>
          )}

          <p className="sr-only" aria-live="polite">
            {feed.data ? `게시글 ${feed.data.total}개` : ""}
          </p>

          {feed.loading ? (
            <LoadingRegion label="게시글을 불러오는 중">
              <div className="flex flex-col gap-3">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-44 rounded-lg" />
                ))}
              </div>
            </LoadingRegion>
          ) : feed.error ? (
            <div className="rounded-lg border border-divider bg-surface">
              <ErrorState title="게시글을 불러오지 못했어요" onRetry={feed.reload} />
            </div>
          ) : !feed.data?.items.length ? (
            <div className="rounded-lg border border-divider bg-surface">
              <EmptyState
                icon={filtered ? <SearchX size={24} /> : <MessagesSquare size={24} />}
                title={filtered ? "조건에 맞는 글이 없어요" : "아직 작성된 글이 없어요"}
                description={filtered ? "검색어나 기간을 바꿔 보세요." : "첫 번째 이야기를 남겨 보세요."}
                action={
                  filtered ? (
                    <Button variant="secondary" onClick={() => update({ q: "", tag: null, period: "all" })}>
                      조건 초기화
                    </Button>
                  ) : (
                    <Button onClick={() => router.push(writeHref)}>글쓰기</Button>
                  )
                }
              />
            </div>
          ) : (
            <>
              <ul className="flex flex-col gap-3">
                {feed.data.items.map((p) => (
                  <li key={p.id}>
                    <PostCard post={{ ...p, ...patches[p.id] }} onToggleLike={toggleLike} onToggleBookmark={toggleBookmark} busy={busy.has(p.id)} />
                  </li>
                ))}
              </ul>
              <Pagination className="mt-8" page={feed.data.page} totalPages={feed.data.totalPages} onChange={goPage} />
            </>
          )}
        </section>

        {/* ── 우측 인기·추천 ── */}
        <CommunityAside />
      </div>
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label={`${label} 조건 해제`}
      className="inline-flex h-8 items-center gap-1 rounded-full bg-secondary-soft pr-2 pl-3 text-body-sm font-medium text-secondary transition-colors hover:bg-[#dbe3ea]"
    >
      {label}
      <X size={14} />
    </button>
  );
}
