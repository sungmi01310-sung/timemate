"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Plus, Search } from "lucide-react";
import { getPopularKeywords } from "@/lib/api/talents";
import { useAsync } from "@/lib/useAsync";
import { talentSearchHref } from "@/lib/search";
import { TimeOrbit } from "./TimeOrbit";
import { useParallax } from "./motion";

/**
 * SECTION 01. Main Visual
 * 대형 타이포 · 3D 시간 궤도 오브젝트 · 재능 찾기/서비스 소개 · 재능 검색 패널(기존 검색 기능 유지)
 * 흰 배경 위에 블루 그라데이션은 오브젝트와 빛 번짐에만 쓴다.
 */
export function HomeHero() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const { data: keywords } = useAsync(getPopularKeywords, []);
  const ref = useRef<HTMLElement>(null);
  useParallax(ref);

  // form submit = Enter 키 + 검색 버튼 모두 처리
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(talentSearchHref({ q: query.trim() }));
  };

  return (
    <section ref={ref} aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-surface">
      {/* 배경 빛 */}
      <div aria-hidden className="absolute -top-40 right-[-10%] -z-10 size-[70vw] max-w-[1100px] rounded-full bg-[radial-gradient(circle,rgb(96_184_242/0.22),transparent_62%)]" />
      <div aria-hidden className="absolute bottom-[-30%] left-[-15%] -z-10 size-[50vw] rounded-full bg-[radial-gradient(circle,rgb(56_103_237/0.08),transparent_65%)]" />

      {/* 3D 오브젝트: 오른쪽으로 크게 걸쳐 잘리도록 */}
      <TimeOrbit className="intro absolute top-[1%] right-[-34%] -z-10 w-[104vw] max-w-[620px] [--d:150ms] sm:right-[-16%] md:top-[46%] md:right-[-14%] md:w-[66vw] md:max-w-[1000px] md:-translate-y-1/2 lg:right-[-9%] lg:w-[60vw]" />

      <div className="page-container relative z-10 flex min-h-[min(calc(100svh-var(--header-h)),880px)] flex-col justify-end pt-[82vw] pb-12 sm:pt-[58vw] md:min-h-[clamp(680px,calc(100svh-var(--header-h)),900px)] md:pt-24 md:pb-16 lg:pb-20">
        <div className="flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[760px]">
            <p className="intro mb-6 flex items-center gap-3 text-body-sm font-semibold text-fg-secondary [--d:0ms] md:text-body-lg">
              <span className="h-px w-8 bg-fg" aria-hidden />
              시간으로 재능을 나누는 플랫폼, TIMEMATE
            </p>
            <h1 id="hero-title" className="text-hero">
              <span className="intro block [--d:80ms]">당신의 시간은</span>
              <span className="intro block [--d:200ms]">
                소중하고 <span className="text-brand-gradient">가치 있다.</span>
              </span>
            </h1>
            <p className="intro mt-6 max-w-md text-body-lg text-fg-secondary [--d:320ms] md:text-[18px]">
              내가 가진 한 시간을 나누면, 누군가의 한 시간을 배울 수 있어요. 돈 대신 시간으로 연결되는 재능 교환.
            </p>
            <div className="intro mt-9 flex flex-wrap gap-2.5 [--d:420ms]">
              <Link
                href="/talents"
                className="group inline-flex h-14 items-center gap-3 rounded-full bg-navy pr-2 pl-7 text-body-lg font-semibold text-white transition-colors hover:bg-point"
              >
                재능 찾기
                <span className="flex size-10 items-center justify-center rounded-full bg-white/15 transition-transform duration-300 group-hover:translate-x-0.5">
                  <ArrowRight size={18} aria-hidden />
                </span>
              </Link>
              <Link
                href="/onboarding"
                className="inline-flex h-14 items-center gap-2 rounded-full border border-border bg-white/70 px-7 text-body-lg font-semibold text-fg backdrop-blur transition-colors hover:border-fg"
              >
                서비스 소개
              </Link>
            </div>
          </div>

          {/* 재능 검색 패널 (유리 질감) */}
          <div className="intro w-full rounded-3xl border border-white/80 bg-white/70 p-5 shadow-lg backdrop-blur-xl [--d:520ms] md:p-6 lg:w-[380px] lg:shrink-0">
            <p className="text-body-sm font-bold text-fg">어떤 재능이 필요하세요?</p>
            <form role="search" aria-label="재능 검색" onSubmit={onSubmit} className="mt-3 flex items-center gap-2 rounded-full border border-border bg-white p-1.5 pl-4 focus-within:border-point">
              <Search size={18} className="shrink-0 text-fg-muted" aria-hidden />
              <input
                type="search"
                aria-label="재능 검색어"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="예: 영상 편집, 기타"
                className="h-10 min-w-0 flex-1 bg-transparent text-body-md outline-none placeholder:text-fg-disabled [&::-webkit-search-cancel-button]:hidden"
              />
              <button type="submit" className="h-10 shrink-0 rounded-full bg-point px-5 text-body-sm font-semibold text-white transition-colors hover:bg-point-hover">
                검색
              </button>
            </form>
            {!!keywords?.length && (
              <div className="mt-4 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-caption font-semibold text-fg-muted">추천 검색어</span>
                {keywords.map((kw) => (
                  <Link
                    key={kw}
                    href={talentSearchHref({ q: kw })}
                    className="rounded-full bg-gray-100 px-3 py-1.5 text-body-sm text-fg-secondary transition-colors hover:bg-point-soft hover:text-point-strong"
                  >
                    {kw}
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-5 flex items-center justify-between border-t border-divider pt-4">
              <Link href="/talents/new" className="inline-flex items-center gap-1.5 rounded-sm text-body-sm font-semibold text-fg hover:text-point-strong">
                <Plus size={16} aria-hidden />
                내 재능 등록하기
              </Link>
              <Link href="/talents?sort=popular" className="inline-flex items-center gap-1 rounded-sm text-body-sm text-fg-muted hover:text-fg">
                인기 재능
                <ArrowUpRight size={15} aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
