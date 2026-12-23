"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronRight, Clock, EyeOff, FileQuestion, Heart, MapPin, Monitor, Pencil } from "lucide-react";
import { Avatar, Button, EmptyState, ErrorState, LoadingRegion, Rating, Skeleton, SkeletonText } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { getProviderTalents, getTalentDetail, type TalentDetailResponse } from "@/lib/api/talents";
import { formatDateKey } from "@/lib/booking/policy";
import { useAsync } from "@/lib/useAsync";
import { cx } from "@/lib/format";
import { TRADE_MODE_LABEL, categoryLabel } from "@/types";
import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/store/authStore";
import { useLikeStore } from "@/store/likeStore";
import { toast } from "@/store/toastStore";
import { TalentReviews } from "@/components/community/TalentReviews";
import { ApplyCard, MobileApplyBar } from "./ApplyCard";
import { DetailSchedule } from "./DetailSchedule";
import { TalentTile } from "./TalentTile";
import { LAST_SEARCH_KEY } from "./useTalentQuery";

/** '목록으로' — 마지막 검색 조건이 있으면 그 URL 로, 없으면 /talents */
function BackToList() {
  const router = useRouter();
  const goBack = () => {
    let qs = "";
    try {
      qs = sessionStorage.getItem(LAST_SEARCH_KEY) ?? "";
    } catch {
      /* 저장소 사용 불가 → 기본 목록 */
    }
    router.push(qs ? `/talents?${qs}` : "/talents");
  };
  return (
    <button type="button" onClick={goBack} className="inline-flex items-center gap-1.5 rounded-sm text-body-sm font-semibold text-fg-muted transition-colors hover:text-fg">
      <ArrowLeft size={16} />
      목록으로
    </button>
  );
}

/** PAGE 02. 재능 상세 */
export function TalentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const detail = useAsync(() => getTalentDetail(id), [id]);

  return (
    // 모바일: 하단 신청 바(약 72px)가 본문 끝을 가리지 않도록 아래 여백 확보
    <div className="-mt-6 -mb-16 bg-surface pb-44 md:-mt-8 lg:-mt-10 lg:pb-16">
      <div className="page-container pt-6 md:pt-8">
        <BackToList />
        <div className="mt-5">
          {detail.loading ? (
            <DetailSkeleton />
          ) : detail.error ? (
            <div className="rounded-md bg-gray-100">
              <ErrorState title="재능 정보를 불러오지 못했어요" onRetry={detail.reload} />
            </div>
          ) : !detail.data ? (
            <div className="rounded-md bg-gray-100">
              <EmptyState
                icon={<FileQuestion size={24} />}
                title="존재하지 않거나 비공개된 재능이에요"
                description="주소를 다시 확인하거나 다른 재능을 찾아보세요."
                action={<Button href="/talents">재능 찾기로 이동</Button>}
              />
            </div>
          ) : (
            <TalentDetailView talent={detail.data} />
          )}
        </div>
      </div>
    </div>
  );
}

/* ── 본문 섹션 구성 (데이터가 있는 섹션만 탭에 나타난다) ── */
type SectionKey = "intro" | "learn" | "curriculum" | "prepare" | "schedule" | "provider" | "reviews";
const SECTION_LABEL: Record<SectionKey, string> = {
  intro: "재능 소개",
  learn: "학습 내용",
  curriculum: "커리큘럼",
  prepare: "준비물·참고사항",
  schedule: "일정",
  provider: "제공자",
  reviews: "후기",
};

function Section({ id, index, title, children }: { id: SectionKey; index: number; title: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-[calc(var(--header-h)+72px)] border-t border-divider pt-10 pb-4 first:border-t-0 first:pt-0">
      <p className="text-pastel-gradient text-body-sm font-bold tabular-nums">{String(index).padStart(2, "0")}</p>
      <h2 id={`${id}-title`} className="mt-1 mb-6 text-[clamp(1.375rem,2.2vw,1.75rem)] font-bold tracking-[-0.03em]">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** 체크 표시 목록 (학습 내용·추천 대상·준비물) */
function CheckList({ items, tone = "point" }: { items: string[]; tone?: "point" | "muted" }) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map((it) => (
        <li key={it} className="flex gap-3 text-body-lg text-fg-secondary">
          <Check size={18} className={cx("mt-1 shrink-0", tone === "point" ? "text-point" : "text-fg-muted")} aria-hidden />
          {it}
        </li>
      ))}
    </ul>
  );
}

/** 섹션 탭: 본문 위에 붙어 다니며, 화면에 보이는 섹션을 표시한다 */
function SectionTabs({ keys }: { keys: SectionKey[] }) {
  const [active, setActive] = useState<SectionKey>(keys[0]);
  // 화면 위쪽(헤더+탭 아래)을 지난 마지막 섹션을 현재 섹션으로 본다. 스크롤마다 rAF 로 한 번만 계산
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const line = 180;
      let current = keys[0];
      for (const k of keys) {
        const el = document.getElementById(k);
        if (el && el.getBoundingClientRect().top <= line) current = k;
      }
      // 맨 아래까지 내리면 마지막 섹션
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = keys[keys.length - 1];
      setActive(current);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [keys]);

  return (
    <nav aria-label="상세 정보 바로가기" className="sticky top-(--header-h) z-20 -mx-(--gutter) mb-10 border-b border-divider bg-white/95 px-(--gutter) backdrop-blur-md lg:mx-0 lg:px-0">
      <ul className="flex gap-6 overflow-x-auto [scrollbar-width:none]">
        {keys.map((k) => (
          <li key={k} className="shrink-0">
            <a
              href={`#${k}`}
              aria-current={active === k ? "true" : undefined}
              className={cx(
                "relative block py-4 text-body-md transition-colors",
                "after:absolute after:inset-x-0 after:bottom-[-1px] after:h-0.5 after:origin-left after:bg-point after:transition-transform after:duration-300",
                active === k ? "font-bold text-fg after:scale-x-100" : "font-medium text-fg-muted after:scale-x-0 hover:text-fg",
              )}
            >
              {SECTION_LABEL[k]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function LikeButton({ talentId }: { talentId: string }) {
  const user = useAuthStore((s) => s.user);
  const liked = useLikeStore((s) => !!user && s.ids.includes(talentId));
  const toggle = useLikeStore((s) => s.toggle);
  const onClick = async () => {
    if (!user) {
      toast.info("로그인 후 관심 재능을 저장할 수 있어요.");
      return;
    }
    try {
      toast.show((await toggle(talentId)) ? "관심 재능에 저장했어요." : "관심 재능에서 뺐어요.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "관심 재능을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  };
  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={liked ? "관심 재능 해제" : "관심 재능 등록"}
      onClick={onClick}
      className={cx(
        "inline-flex h-11 items-center gap-2 rounded-full px-4.5 text-body-sm font-semibold transition-[background-color,color,transform] active:scale-95",
        liked ? "bg-point-soft text-point-strong" : "bg-gray-100 text-fg hover:bg-gray-200",
      )}
    >
      <Heart size={18} className={cx("transition-colors", liked && "fill-point text-point")} aria-hidden />
      {liked ? "관심 재능" : "관심 재능 저장"}
    </button>
  );
}

function TalentDetailView({ talent }: { talent: TalentDetailResponse }) {
  const others = useAsync(() => getProviderTalents(talent.provider.id, talent.id), [talent.provider.id, talent.id]);
  const ModeIcon = talent.mode === "offline" ? MapPin : Monitor;

  const keys = useMemo<SectionKey[]>(
    () => [
      "intro",
      ...(talent.offerings.length ? (["learn"] as const) : []),
      ...(talent.process.length ? (["curriculum"] as const) : []),
      ...(talent.materials.length || talent.notes.length ? (["prepare"] as const) : []),
      "schedule",
      "provider",
      "reviews",
    ],
    [talent],
  );
  const n = (k: SectionKey) => keys.indexOf(k) + 1;

  return (
    <>
      {talent.isOwner && (
        <div className={cx("mb-6 flex flex-wrap items-center gap-3 rounded-md p-4", talent.status === "ACTIVE" ? "bg-sky-tint" : "bg-warning-soft")}>
          <p className="mr-auto flex items-center gap-2 text-body-sm">
            {talent.status === "ACTIVE" ? (
              <>내가 등록한 재능이에요. 받은 신청은 <strong>거래 관리</strong>에서 확인할 수 있어요.</>
            ) : (
              <>
                <EyeOff size={16} aria-hidden /> 비활성화된 재능이에요. 나에게만 보이고 새 신청을 받지 않아요.
              </>
            )}
          </p>
          <Button href="/my/trades?tab=received" variant="outline" size="sm">
            거래 관리
          </Button>
          {talent.status === "ACTIVE" && (
            <Button href={`/talents/${talent.id}/edit`} size="sm" leftIcon={<Pencil size={15} />}>
              재능 수정
            </Button>
          )}
        </div>
      )}

      {/* ── 대표 이미지 ── */}
      <div className="overflow-hidden rounded-lg">
        <TalentImage
          src={talent.images[0]}
          category={talent.category} seed={talent.id}
          alt={`${talent.title} 대표 이미지`}
          className="aspect-[4/3] w-full animate-fade-in bg-pastel! sm:aspect-[16/8] lg:aspect-[21/9]"
          iconClassName="size-16 md:size-24"
        />
      </div>

      {/* ── 타이틀: 카테고리 · 제목 · 요약 · 평점 · 관심 ── */}
      <header className="mt-8 grid grid-cols-1 gap-6 md:mt-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-body-sm font-semibold">
            <Link href={`/talents?category=${talent.category}`} className="rounded-sm text-point hover:underline hover:underline-offset-2">
              {categoryLabel(talent.category)}
            </Link>
            <span aria-hidden className="text-divider">|</span>
            <span className="inline-flex items-center gap-1 text-fg-muted">
              <ModeIcon size={14} aria-hidden />
              {TRADE_MODE_LABEL[talent.mode]}
              {talent.mode !== "online" && talent.region && ` · ${talent.region}`}
            </span>
          </p>
          <h1 className="mt-3 text-[clamp(1.75rem,3.6vw,2.75rem)] leading-[1.25] font-bold tracking-[-0.035em] text-fg">{talent.title}</h1>
          {talent.summary && <p className="mt-3 max-w-3xl text-body-lg text-fg-secondary">{talent.summary}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-body-sm text-fg-muted">
            <a href="#provider" className="inline-flex items-center gap-2 font-semibold text-fg hover:underline hover:underline-offset-2">
              <Avatar name={talent.provider.nickname} src={talent.provider.avatarUrl} size={26} />
              {talent.provider.nickname}
            </a>
            <a href="#reviews" className="hover:underline hover:underline-offset-2">
              <Rating value={talent.rating} count={talent.reviewCount} />
            </a>
            <span className="inline-flex items-center gap-1">
              <Clock size={14} aria-hidden /> {talent.hours}시간 · {talent.requiredTimeCoin} TC
            </span>
          </div>
        </div>
        {!talent.isOwner && (
          <div className="flex gap-2">
            <LikeButton talentId={talent.id} />
          </div>
        )}
      </header>

      <div className="mt-10 grid grid-cols-1 items-start gap-10 md:mt-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14">
        {/* ── 왼쪽: 본문 (에디토리얼) ── */}
        <div className="min-w-0">
          <SectionTabs keys={keys} />

          <div className="flex flex-col gap-10">
            <Section id="intro" index={n("intro")} title="재능 소개">
              <p className="text-[17px] leading-[1.85] whitespace-pre-line text-fg-secondary md:text-[18px]">{talent.description}</p>
              {talent.targets.length > 0 && (
                <div className="mt-8 rounded-md bg-sky-tint p-6">
                  <h3 className="mb-3 text-body-md font-bold text-fg">이런 분께 추천해요</h3>
                  <CheckList items={talent.targets} />
                </div>
              )}
            </Section>

            {talent.offerings.length > 0 && (
              <Section id="learn" index={n("learn")} title="학습 내용">
                <CheckList items={talent.offerings} />
              </Section>
            )}

            {talent.process.length > 0 && (
              <Section id="curriculum" index={n("curriculum")} title="커리큘럼">
                <ol className="relative flex flex-col gap-6 pl-12 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-divider">
                  {talent.process.map((p, i) => (
                    <li key={p} className="relative">
                      <span className="absolute top-0 -left-12 flex size-8 items-center justify-center rounded-full bg-white text-body-sm font-bold text-point ring-1 ring-divider">
                        {i + 1}
                      </span>
                      <p className="pt-1 text-body-lg text-fg">{p}</p>
                    </li>
                  ))}
                </ol>
              </Section>
            )}

            {(talent.materials.length > 0 || talent.notes.length > 0) && (
              <Section id="prepare" index={n("prepare")} title="준비물 및 참고사항">
                <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
                  {talent.materials.length > 0 && (
                    <div>
                      <h3 className="mb-3 text-body-md font-bold">준비물</h3>
                      <CheckList items={talent.materials} tone="muted" />
                    </div>
                  )}
                  {talent.notes.length > 0 && (
                    <div>
                      <h3 className="mb-3 text-body-md font-bold text-warning">유의사항</h3>
                      <ul className="flex flex-col gap-2 text-body-md text-fg-secondary">
                        {talent.notes.map((note) => (
                          <li key={note} className="flex gap-2">
                            <span aria-hidden className="mt-[10px] size-1 shrink-0 rounded-full bg-fg-muted" />
                            {note}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </Section>
            )}

            <Section id="schedule" index={n("schedule")} title="제공 가능 일정">
              <dl className="mb-5 flex flex-wrap gap-x-8 gap-y-1 text-body-sm">
                <div className="flex gap-2">
                  <dt className="text-fg-muted">진행 방식</dt>
                  <dd className="font-semibold">
                    {TRADE_MODE_LABEL[talent.mode]}
                    {talent.mode !== "online" && talent.region ? ` · ${talent.region}` : ""}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-fg-muted">예상 소요 시간</dt>
                  <dd className="font-semibold">{talent.hours}시간</dd>
                </div>
              </dl>
              <DetailSchedule schedule={talent.schedule} hours={talent.hours} />
              {talent.blockedDates.length > 0 && (
                <p className="mt-4 text-body-sm text-fg-secondary">
                  <span className="font-semibold">예약 불가 날짜</span> · {talent.blockedDates.map((d) => formatDateKey(d)).join(", ")}
                </p>
              )}
              <p className="mt-3 text-caption text-fg-muted">모든 시간은 한국 시간(KST) 기준이에요. 정확한 날짜와 시작 시간은 신청 단계에서 선택해요.</p>
            </Section>

            <Section id="provider" index={n("provider")} title="제공자 소개">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
                <Avatar name={talent.provider.nickname} src={talent.provider.avatarUrl} size={88} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-[22px] font-bold tracking-[-0.02em]">{talent.provider.nickname}</h3>
                  <p className="mt-1 text-body-sm text-fg-muted">받은 신청 {talent.bookingCount}건</p>
                  <p className="mt-4 text-body-lg whitespace-pre-line text-fg-secondary">{talent.provider.bio || "아직 자기소개를 작성하지 않았어요."}</p>
                  <Link
                    href={`/talents?provider=${talent.provider.id}`}
                    className="mt-5 inline-flex items-center gap-1 rounded-sm text-body-md font-semibold text-fg underline-offset-4 hover:text-point-strong hover:underline"
                  >
                    {talent.provider.nickname}님의 재능 전체 보기
                    <ChevronRight size={16} aria-hidden />
                  </Link>
                </div>
              </div>
            </Section>

            <Section id="reviews" index={n("reviews")} title="이용 후기">
              <TalentReviews talentId={Number(talent.id)} />
            </Section>
          </div>

          {others.data && others.data.length > 0 && (
            <section aria-labelledby="others-title" className="mt-16 border-t border-fg pt-8">
              <h2 id="others-title" className="mb-6 text-[20px] font-bold tracking-[-0.02em]">
                {talent.provider.nickname}님의 다른 재능
              </h2>
              <ul className="grid grid-cols-1 gap-x-5 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
                {others.data.map((t) => (
                  <li key={t.id}>
                    <TalentTile talent={t} provider={t.provider} size="sm" />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* ── 오른쪽: 예약 패널 (PC sticky) ── */}
        <div className="hidden lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:block">
          <ApplyCard talent={talent} />
        </div>
      </div>

      <MobileApplyBar talent={talent} />
    </>
  );
}

function DetailSkeleton() {
  return (
    <LoadingRegion label="재능 정보를 불러오는 중">
      <Skeleton className="aspect-[4/3] w-full rounded-lg sm:aspect-[16/8] lg:aspect-[21/9]" />
      <div className="mt-8 flex flex-col gap-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-3/4 max-w-2xl" />
        <Skeleton className="h-5 w-1/2 max-w-md" />
      </div>
      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14">
        <SkeletonText lines={6} />
        <Skeleton className="hidden h-96 rounded-lg lg:block" />
      </div>
    </LoadingRegion>
  );
}
