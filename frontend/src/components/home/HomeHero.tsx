"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Image from "next/image";
import { ArrowRight, ArrowUpRight, Plus, Search } from "lucide-react";
import { getPopularKeywords } from "@/lib/api/talents";
import { useAsync } from "@/lib/useAsync";
import { talentSearchHref } from "@/lib/search";
import { BRAND } from "@/lib/brandImages";

/**
 * SECTION 01. Main Visual (STEP 18)
 * 비대칭 구성 — 왼쪽: HTML 헤드라인·CTA·재능 검색(기존 검색 기능 유지) / 오른쪽: 함께 배우는 사람들 대형 사진.
 * PC: 사진이 화면 오른쪽 끝까지 붙고, 왼쪽 가장자리만 흰 배경으로 부드럽게 사라진다(mask).
 * 모바일·태블릿: 사진을 위에 따로 두고 문구는 아래 — 글자가 인물을 가리지 않는다.
 * 사진은 AI 예시 이미지(실제 회원 아님). 첫 화면 핵심 이미지라 먼저 불러온다.
 */
export function HomeHero() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const { data: keywords } = useAsync(getPopularKeywords, []);

  // form submit = Enter 키 + 검색 버튼 모두 처리
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(talentSearchHref({ q: query.trim() }));
  };

  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-surface">
      {/* 사진 — 모바일·태블릿: 맨 위 단독 / PC: 오른쪽 끝까지, 왼쪽 가장자리는 흰 배경으로 사라짐 */}
      <div className="intro relative aspect-[16/10] w-full [--d:100ms] sm:aspect-[2/1] lg:absolute lg:inset-y-0 lg:right-0 lg:aspect-auto lg:w-[56%] lg:[mask-image:linear-gradient(to_right,transparent,#000_24%)] xl:w-[58%]">
        <Image
          src={BRAND.mainHero.src}
          alt={BRAND.mainHero.alt}
          fill
          loading="eager"
          fetchPriority="high"
          placeholder="blur"
          sizes="(min-width: 1024px) 58vw, 100vw"
          className="object-cover object-[80%_50%] lg:object-[72%_50%]"
        />
      </div>

      <div className="page-container relative z-10 pt-10 pb-14 md:pt-14 md:pb-16 lg:flex lg:min-h-[clamp(680px,calc(100svh-var(--header-h)),860px)] lg:items-center lg:py-20">
        <div className="max-w-[640px] lg:w-[48%] xl:w-[44%]">
          <div>
            <p className="intro mb-6 flex items-center gap-3 text-body-sm font-semibold text-fg-secondary [--d:0ms] md:text-body-lg">
              <span className="h-px w-8 bg-fg" aria-hidden />
              시간으로 재능을 나누는 플랫폼, TIMEMATE
            </p>
            <h1 id="hero-title" className="text-hero lg:text-[clamp(3rem,5vw,5rem)]">
              <span className="intro block [--d:80ms]">당신의 시간은</span>
              <span className="intro block [--d:200ms]">
                소중하고 <span className="text-point">가치 있다.</span>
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

          {/* 재능 검색 패널 — 기존 검색 기능 그대로 */}
          <div className="intro mt-10 w-full rounded-2xl border border-border bg-white p-5 shadow-sm [--d:520ms] md:p-6 lg:max-w-[480px]">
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
