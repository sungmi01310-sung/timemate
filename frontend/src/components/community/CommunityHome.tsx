"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { BRAND } from "@/lib/brandImages";
import { ArrowUpRight, Flag, MessagesSquare, PenLine, SearchX, Users, X } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingRegion, Pagination, SearchInput, Select, Skeleton } from "@/components/common";
import { cx } from "@/lib/format";
import { FeedPost } from "./FeedPost";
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

/** 커뮤니티 메인 — 하늘 띠 Hero(모임·챌린지 바로가기) + (카테고리 | 매거진형 피드 | 인기·추천) 3단 */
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
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
      {/* ── Hero: 옅은 하늘 띠 + 큰 제목 + 모임·챌린지 바로가기 ── */}
      <section aria-labelledby="community-hero" className="bg-sky-tint">
        <div className="page-container grid gap-8 py-10 md:py-14 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end">
          <div>
            <h1 id="community-hero" className="text-[clamp(2rem,4.2vw,3.25rem)] leading-[1.15] font-bold tracking-tight text-balance">
              함께 나누고, 함께 성장하는 우리.
            </h1>
            <p className="mt-4 max-w-xl text-body-md text-fg-secondary text-pretty">새로운 배움과 경험을 공유하고 나와 같은 관심사를 가진 메이트를 만나보세요.</p>
            <div className="mt-7 flex flex-wrap gap-2">
              <Button href={writeHref} leftIcon={<MessagesSquare size={18} />}>
                이야기 나누기
              </Button>
              <Button href="/community/groups" variant="outline" leftIcon={<Users size={18} />}>
                모임 둘러보기
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            {/* 커뮤니티 분위기 사진 (AI 예시 이미지 — 실제 회원 사진 아님). 실제 게시글 사진은 피드에서 그대로 보인다 */}
            <div className="relative hidden aspect-[16/9] overflow-hidden rounded-xl md:block">
              <Image src={BRAND.communityHero.src} alt={BRAND.communityHero.alt} fill placeholder="blur" loading="eager" sizes="(min-width: 1024px) 420px, 100vw" className="object-cover" />
            </div>
          <div className="grid grid-cols-2 gap-3">
            <QuickLink href="/community/groups" icon={<Users size={20} />} title="스터디·모임" desc="같은 관심사 메이트와 함께" tone="bg-pastel text-navy" />
            <QuickLink href="/community/challenges" icon={<Flag size={20} />} title="성장 챌린지" desc="매일 인증하며 목표 달성" tone="bg-tab-active text-white" />
          </div>
          </div>
        </div>
      </section>

      <div className="page-container pt-8 md:pt-10">
        {/* 태블릿·모바일: 가로 스크롤 카테고리 */}
        <div className="mb-5 lg:hidden">
          <CommunityNav variant="chips" category={query.category} onSelect={(c) => update({ category: c }, true)} />
        </div>

        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[minmax(0,1fr)_280px] lg:grid-cols-[180px_minmax(0,1fr)_300px] lg:gap-10">
          {/* ── 좌측 카테고리 (PC) ── */}
          <aside className="hidden lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:block">
            <CommunityNav variant="side" category={query.category} onSelect={(c) => update({ category: c }, true)} />
          </aside>

          {/* ── 중앙 피드 ── */}
          <section ref={feedRef} aria-labelledby="feed-title" className="min-w-0 scroll-mt-[calc(var(--header-h)+16px)]">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="feed-title" className="text-[1.625rem] leading-tight font-bold tracking-tight">
                  {heading}
                </h2>
                <p className="mt-1 text-body-sm text-fg-muted">{desc}</p>
              </div>
              <Button href={writeHref} size="sm" leftIcon={<PenLine size={16} />}>
                글쓰기
              </Button>
            </div>

            <form role="search" aria-label="게시글 검색" onSubmit={(e) => (e.preventDefault(), !tooShort && update({ q: trimmed }))} className="mb-4">
              <SearchInput
                aria-label="게시글 검색어"
                value={input}
                onValueChange={setInput}
                placeholder="제목, 내용, 닉네임, #태그로 검색"
                maxLength={50}
                hint={tooShort ? "검색어는 2자 이상 입력해 주세요." : undefined}
              />
            </form>

            <div className="flex flex-wrap items-center gap-3 border-b border-divider pb-3">
              <div role="group" aria-label="정렬" className="flex items-center gap-4">
                {FEED_SORTS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    aria-pressed={query.sort === s.value}
                    onClick={() => update({ sort: s.value })}
                    className={cx(
                      "relative py-1 text-body-md font-semibold transition-colors",
                      query.sort === s.value ? "text-fg after:absolute after:inset-x-0 after:-bottom-3.25 after:h-0.5 after:bg-point" : "text-fg-muted hover:text-fg",
                    )}
                  >
                    {SORT_LABEL[s.value]}
                  </button>
                ))}
              </div>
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
              <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="적용 중인 조건">
                {query.q && <FilterChip label={`"${query.q}"`} onClear={() => update({ q: "" })} />}
                {query.tag && <FilterChip label={`#${query.tag}`} onClear={() => update({ tag: null })} />}
              </div>
            )}

            <p className="sr-only" aria-live="polite">
              {feed.data ? `게시글 ${feed.data.total}개` : ""}
            </p>

            {feed.loading ? (
              <LoadingRegion label="게시글을 불러오는 중">
                <div className="mt-5 flex flex-col gap-4">
                  <Skeleton className="h-64 rounded-2xl" />
                  {Array.from({ length: 3 }, (_, i) => (
                    <Skeleton key={i} className="h-36 rounded-xl" />
                  ))}
                </div>
              </LoadingRegion>
            ) : feed.error ? (
              <div className="mt-5 rounded-2xl bg-gray-50">
                <ErrorState title="게시글을 불러오지 못했어요" onRetry={feed.reload} />
              </div>
            ) : !feed.data?.items.length ? (
              <div className="mt-5 rounded-2xl bg-gray-50">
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
                <ul className="divide-y divide-divider">
                  {feed.data.items.map((p, i) => {
                    // 첫 페이지 첫 글을 매거진 대표 카드로 (정렬 결과 그대로 — 임의 선정 아님)
                    const feature = i === 0 && feed.data!.page === 1;
                    return (
                      <li key={p.id} className={feature ? "mt-5 border-b-0 pb-2" : undefined}>
                        <FeedPost post={{ ...p, ...patches[p.id] }} feature={feature} onToggleLike={toggleLike} onToggleBookmark={toggleBookmark} busy={busy.has(p.id)} />
                      </li>
                    );
                  })}
                </ul>
                <Pagination className="mt-8" page={feed.data.page} totalPages={feed.data.totalPages} onChange={goPage} />
              </>
            )}
          </section>

          {/* ── 우측 인기·추천 ── */}
          <CommunityAside />
        </div>
      </div>
    </div>
  );
}

/** 정렬 탭 표기 — 추천(인기)·최신·댓글 */
const SORT_LABEL: Record<FeedSort, string> = { latest: "최신", popular: "인기", comments: "댓글 많은" };

function QuickLink({ href, icon, title, desc, tone }: { href: string; icon: React.ReactNode; title: string; desc: string; tone: string }) {
  return (
    <Link href={href} className={cx("group flex aspect-[5/4] flex-col justify-between rounded-2xl p-5 transition-transform hover:-translate-y-0.5 motion-reduce:transition-none", tone)}>
      <span className="flex size-10 items-center justify-center rounded-full bg-white/35" aria-hidden>
        {icon}
      </span>
      <span>
        <span className="flex items-center gap-1 text-body-md font-bold">
          {title}
          <ArrowUpRight size={16} aria-hidden className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </span>
        <span className="mt-0.5 block text-caption opacity-85">{desc}</span>
      </span>
    </Link>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label={`${label} 조건 해제`}
      className="inline-flex h-8 items-center gap-1 rounded-full bg-point-soft pr-2 pl-3 text-body-sm font-medium text-point-strong transition-colors hover:bg-[#dde7fd]"
    >
      {label}
      <X size={14} />
    </button>
  );
}
