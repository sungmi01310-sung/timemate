"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Heart, SearchX } from "lucide-react";
import { EmptyState, ErrorState, LoadingRegion, Skeleton } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { getPopularTalents, getRecommendedTalents, type TalentWithProvider } from "@/lib/api/talents";
import { ApiError } from "@/lib/api/client";
import { useAsync } from "@/lib/useAsync";
import { cx } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import { useLikeStore } from "@/store/likeStore";
import { toast } from "@/store/toastStore";
import { CATEGORIES, categoryLabel, type CategoryId } from "@/types";
import { LineReveal } from "./motion";

type Mode = "recommended" | "popular";
type PopularFilter = "all" | CategoryId;

/* 타일 크기 순환: 큰 것 → 작은 것 → 중간 … (이미지 중심, 크기를 섞어 리듬을 만든다) */
const SIZES = ["w-[300px] md:w-[420px] aspect-[4/5]", "w-[240px] md:w-[300px] aspect-[3/4]", "w-[260px] md:w-[340px] aspect-[1/1]", "w-[240px] md:w-[300px] aspect-[3/4]"];

/**
 * SECTION 04. Talent Discovery — 추천 재능 · 인기 재능 (기존 API·관심 저장 기능 그대로)
 * 블루 그라데이션 밴드 위에 왼쪽 제목·탭, 오른쪽 가로 슬라이더(스크롤 스냅, 터치 스와이프).
 */
export function TalentDiscovery() {
  const user = useAuthStore((s) => s.user);
  const [mode, setMode] = useState<Mode>("recommended");
  const [filter, setFilter] = useState<PopularFilter>("all");
  const trackRef = useRef<HTMLUListElement>(null);

  // 추천: 신청이 많은 재능 → 최신순 (내 재능 제외)
  const recommended = useAsync(() => getRecommendedTalents({ excludeUserId: user?.id }), [user?.id]);
  const popular = useAsync(() => getPopularTalents({ category: filter === "all" ? undefined : filter }), [filter]);
  const res = mode === "recommended" ? recommended : popular;

  const moreHref = mode === "recommended" ? "/talents?sort=recommended" : filter === "all" ? "/talents?sort=popular" : `/talents?sort=popular&category=${filter}`;

  const scrollBy = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.min(el.clientWidth * 0.8, 680), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return (
    <section
      id="discover"
      aria-labelledby="discover-title"
      className="relative isolate scroll-mt-24 overflow-hidden bg-[linear-gradient(160deg,#eef3ff_0%,#e6f3fd_55%,#f4f9ff_100%)] py-20 md:py-28"
    >
      <div aria-hidden className="absolute -top-40 -left-40 -z-10 size-[560px] rounded-full bg-[radial-gradient(circle,rgb(56_103_237/0.22),transparent_65%)] blur-2xl" />
      <div aria-hidden className="absolute -right-32 -bottom-48 -z-10 size-[640px] rounded-full bg-[radial-gradient(circle,rgb(96_184_242/0.35),transparent_65%)] blur-2xl" />

      <div className="page-container grid grid-cols-1 gap-10 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-12">
        {/* 왼쪽: 제목 · 탭 · 이동 */}
        <div className="flex flex-col">
          <LineReveal id="discover-title" className="text-section" lines={["지금, 이런 재능이", "나눠지고 있어요"]} />
          <p className="mt-4 text-body-lg text-fg-secondary">
            {mode === "recommended" ? (user ? "신청이 많은 재능부터 골라봤어요." : "후기로 검증된 재능을 만나보세요.") : "지금 가장 많이 찾는 재능이에요."}
          </p>

          <div role="tablist" aria-label="재능 보기 방식" className="mt-8 inline-flex self-start rounded-full bg-white/70 p-1 backdrop-blur">
            {(
              [
                ["recommended", user ? "추천 재능" : "평점 높은 재능"],
                ["popular", "인기 재능"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={mode === v}
                onClick={() => setMode(v)}
                className={cx(
                  "h-10 rounded-full px-5 text-body-sm font-semibold transition-colors",
                  mode === v ? "bg-navy text-white" : "text-fg-secondary hover:text-fg",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === "popular" && (
            <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="인기 재능 카테고리">
              {[{ id: "all" as const, label: "전체" }, ...CATEGORIES].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={filter === c.id}
                  onClick={() => setFilter(c.id)}
                  className={cx(
                    "h-8 rounded-full border px-3 text-body-sm transition-colors",
                    filter === c.id ? "border-point bg-point text-white" : "border-white bg-white/60 text-fg-secondary hover:border-point hover:text-point-strong",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}

          <div className="mt-8 flex items-center gap-2 lg:mt-auto lg:pt-10">
            <button type="button" aria-label="이전 재능" onClick={() => scrollBy(-1)} className="flex size-12 items-center justify-center rounded-full border border-fg/15 bg-white/70 transition-colors hover:bg-white">
              <ArrowLeft size={18} />
            </button>
            <button type="button" aria-label="다음 재능" onClick={() => scrollBy(1)} className="flex size-12 items-center justify-center rounded-full bg-navy text-white transition-colors hover:bg-point">
              <ArrowRight size={18} />
            </button>
            <Link href={moreHref} className="ml-3 rounded-sm text-body-sm font-semibold text-fg underline-offset-4 hover:underline">
              전체 보기
            </Link>
          </div>
        </div>

        {/* 오른쪽: 가로 슬라이더 (오른쪽 화면 끝까지 흘러나감) */}
        <div className="min-w-0 lg:-mr-[max(var(--gutter),calc((100vw-80rem)/2))]">
          {res.loading ? (
            <LoadingRegion label="재능을 불러오는 중">
              <div className="flex gap-4 overflow-hidden">
                {SIZES.map((s, i) => (
                  <Skeleton key={i} className={cx("shrink-0 rounded-2xl bg-white/70", s)} />
                ))}
              </div>
            </LoadingRegion>
          ) : res.error ? (
            <div className="rounded-2xl bg-white/80">
              <ErrorState title="재능 목록을 불러오지 못했어요" onRetry={res.reload} />
            </div>
          ) : !res.data?.length ? (
            <div className="rounded-2xl bg-white/80">
              <EmptyState icon={<SearchX size={24} />} title="아직 등록된 재능이 없어요" description="다른 카테고리를 선택해 보세요." />
            </div>
          ) : (
            <ul
              ref={trackRef}
              aria-label={mode === "recommended" ? "추천 재능 목록" : "인기 재능 목록"}
              className="-my-4 flex snap-x snap-mandatory items-end gap-4 overflow-x-auto py-4 pr-[var(--gutter)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {res.data.map((t, i) => (
                <li key={t.id} className={cx("shrink-0 snap-start", SIZES[i % SIZES.length])}>
                  <TalentTile talent={t} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

/** 이미지 중심 재능 타일: 이미지 위 하단 그라데이션 + 정보, 오른쪽 위 관심 저장 */
function TalentTile({ talent: t }: { talent: TalentWithProvider }) {
  const router = useRouter();
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);
  const liked = useLikeStore((s) => isLoggedIn && s.ids.includes(t.id));
  const toggleLike = useLikeStore((s) => s.toggle);

  const onToggleLike = async () => {
    if (!isLoggedIn) {
      toast.info("로그인 후 관심 재능을 저장할 수 있어요.");
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    try {
      toast.show((await toggleLike(t.id)) ? "관심 재능에 저장했어요." : "관심 재능에서 뺐어요.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "관심 재능을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  };

  return (
    <article className="group relative size-full overflow-hidden rounded-2xl bg-secondary shadow-md">
      <Link href={`/talents/${t.id}`} className="absolute inset-0 rounded-2xl" aria-label={`${t.title}, ${t.provider.nickname}, ${t.requiredTimeCoin ?? t.hours} TC`}>
        <TalentImage
          src={t.imageUrl}
          category={t.category} seed={t.id}
          className="size-full bg-[linear-gradient(160deg,#2f4fb8_0%,#4d8fe8_58%,#86ccf5_100%)] transition-transform duration-700 ease-out group-hover:scale-[1.06]"
          iconClassName="size-14 -translate-y-8"
        />
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-3/5 bg-[linear-gradient(to_top,rgb(14_18_28/0.85),transparent)]" />
        <span aria-hidden className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-5 text-white">
          <span className="text-caption font-semibold text-white/75">{categoryLabel(t.category)}</span>
          <span className="line-clamp-2 text-[19px] leading-snug font-bold tracking-[-0.02em] md:text-[21px]">{t.title}</span>
          <span className="mt-1 flex items-center justify-between gap-2 text-body-sm text-white/80">
            <span className="truncate">{t.provider.nickname}</span>
            <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-caption font-bold text-white backdrop-blur">{t.requiredTimeCoin ?? t.hours} TC</span>
          </span>
        </span>
      </Link>
      <button
        type="button"
        onClick={() => void onToggleLike()}
        aria-pressed={liked}
        aria-label={liked ? "관심 재능에서 빼기" : "관심 재능에 저장"}
        className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full bg-white/85 text-fg backdrop-blur transition-colors hover:bg-white"
      >
        <Heart size={18} className={liked ? "fill-point text-point" : undefined} />
      </button>
    </article>
  );
}
