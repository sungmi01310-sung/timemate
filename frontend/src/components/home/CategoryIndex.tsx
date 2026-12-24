"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { CATEGORY_ICON } from "@/components/domain";
import { CATEGORIES } from "@/types";
import { talentSearchHref } from "@/lib/search";
import { LineReveal } from "./motion";
import { CATEGORY_PHOTO } from "@/lib/brandImages";
import type { CategoryId } from "@/types";

/** 분야마다 한 줄 설명 (안내 문구일 뿐, 수치는 넣지 않는다) */
const DESC: Record<(typeof CATEGORIES)[number]["id"], string> = {
  dev: "코딩 입문부터 포트폴리오 리뷰까지",
  design: "포토샵·피그마, 브랜딩과 일러스트",
  video: "촬영, 컷 편집, 숏폼 만들기",
  music: "악기, 보컬, 작곡과 믹싱",
  language: "회화 연습과 시험 준비",
  hobby: "그림, 요리, 공예처럼 즐거운 것",
  sports: "러닝, 요가, 홈트 루틴",
  etc: "그 밖의 모든 재능",
};

/**
 * SECTION 05. Category — 아이콘 카드 반복 대신 '목차'처럼 읽히는 대형 타이포 리스트.
 * 위에는 분야 이름이 천천히 흐르는 띠(장식, 동작 줄이기 시 정지), 아래는 실제 이동 링크(재능 찾기 ?category=).
 * STEP 18: PC 는 왼쪽 고정 영역에 마우스를 올린(또는 포커스한) 분야의 대표 사진을 크게, 모바일은 행마다 작은 사진.
 * 사진은 AI 예시 이미지 — 분야 분위기 안내용이며 실제 재능·제공자가 아니다.
 */
export function CategoryIndex() {
  const names = CATEGORIES.map((c) => c.label);
  const [active, setActive] = useState<CategoryId>("dev");
  return (
    <section aria-labelledby="category-title" className="overflow-hidden bg-surface py-24 md:py-36">
      {/* 흐르는 분야 이름 띠 (장식) */}
      <div aria-hidden className="relative mb-16 flex overflow-hidden md:mb-24">
        <div className="flex shrink-0 animate-marquee items-center motion-reduce:animate-none">
          {[...names, ...names].map((n, i) => (
            <span key={i} className="flex items-center text-[clamp(3rem,9vw,8rem)] leading-none font-extrabold tracking-[-0.05em] whitespace-nowrap text-transparent [-webkit-text-stroke:1.5px_#cdd1d7]">
              {n}
              <span className="mx-[0.35em] inline-block size-[0.22em] rounded-full bg-brand-gradient" />
            </span>
          ))}
        </div>
      </div>

      <div className="page-container grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
        <div className="lg:sticky lg:top-[calc(var(--header-h)+40px)] lg:self-start">
          <LineReveal id="category-title" className="text-section" lines={["어떤 시간을", "나누고 싶나요?"]} />
          <p className="mt-4 max-w-xs text-body-lg text-fg-secondary">관심 분야를 고르면 그 분야의 재능만 모아 볼 수 있어요.</p>
          {/* 선택한 분야 사진 (PC) — 모든 사진을 겹쳐 두고 투명도만 바꿔 전환 (늦게 뜨거나 자리가 흔들리지 않게) */}
          <div aria-hidden className="relative mt-10 hidden aspect-[4/3] overflow-hidden rounded-xl bg-gray-100 lg:block">
            {CATEGORIES.map((c) => (
              <Image
                key={c.id}
                src={CATEGORY_PHOTO[c.id].src}
                alt=""
                fill
                sizes="33vw"
                className={`object-cover transition-opacity duration-500 ${active === c.id ? "opacity-100" : "opacity-0"}`}
              />
            ))}
          </div>
        </div>

        <ul className="grid grid-cols-1 border-t border-fg sm:grid-cols-2 sm:gap-x-10">
          {CATEGORIES.map((c, i) => {
            const Icon = CATEGORY_ICON[c.id];
            return (
              <li key={c.id} className="border-b border-border">
                <Link
                  href={talentSearchHref({ category: c.id })}
                  onMouseEnter={() => setActive(c.id)}
                  onFocus={() => setActive(c.id)}
                  className="group flex items-center gap-4 py-6 md:py-7"
                >
                  <span className="w-7 text-body-sm font-semibold text-fg-muted tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  {/* 모바일·태블릿: 행마다 작은 사진 */}
                  <span aria-hidden className="relative aspect-[3/2] w-20 shrink-0 overflow-hidden rounded-md bg-gray-100 lg:hidden">
                    <Image src={CATEGORY_PHOTO[c.id].src} alt="" fill sizes="80px" className="object-cover" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[26px] font-bold tracking-[-0.03em] transition-colors duration-300 group-hover:text-point md:text-[32px]">{c.label}</span>
                    <span className="mt-1 block truncate text-body-sm text-fg-muted">{DESC[c.id]}</span>
                  </span>
                  <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border text-fg-secondary transition-[background-color,border-color,color] duration-300 group-hover:border-transparent group-hover:bg-point group-hover:text-white">
                    <Icon size={20} strokeWidth={1.8} aria-hidden className="transition-transform duration-300 group-hover:-translate-y-10" />
                    <ArrowUpRight size={20} aria-hidden className="absolute translate-y-10 transition-transform duration-300 group-hover:translate-y-0" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
