"use client";

import Link from "next/link";
import { useRef } from "react";
import { ArrowUpRight, Code2, Dumbbell, Languages, PenTool, type LucideIcon } from "lucide-react";
import { Reveal } from "@/components/common";
import { LineReveal, useParallax } from "@/components/home/motion";
import { talentSearchHref } from "@/lib/search";
import { CATEGORIES, type CategoryId } from "@/types";
import { cx } from "@/lib/format";
import { Photo } from "./Photo";
import type { AboutPhotoKey, AboutPhotoSrc } from "./photos";

type Story = {
  photo: AboutPhotoKey;
  category: CategoryId;
  icon: LucideIcon;
  line: string;
  /** 매거진 배치: 칸 위치·비율·스크롤 속도 */
  layout: string;
  frame: string;
  speed: number;
  tone: "blue" | "sky" | "ink";
};

const STORIES: Story[] = [
  { photo: "dev", category: "dev", icon: Code2, line: "코드 리뷰 한 시간이, 누군가의 첫 포트폴리오가 됩니다.", layout: "lg:col-start-1 lg:col-span-5", frame: "aspect-[4/5]", speed: -24, tone: "ink" },
  { photo: "design", category: "design", icon: PenTool, line: "피그마 한 시간이, 누군가의 첫 브랜드가 됩니다.", layout: "lg:col-start-7 lg:col-span-6 lg:mt-40", frame: "aspect-[4/3]", speed: 24, tone: "blue" },
  { photo: "sports", category: "sports", icon: Dumbbell, line: "러닝 자세 한 시간이, 누군가의 첫 완주가 됩니다.", layout: "lg:col-start-2 lg:col-span-4", frame: "aspect-square", speed: 16, tone: "sky" },
  { photo: "language", category: "language", icon: Languages, line: "회화 연습 한 시간이, 누군가의 첫 여행이 됩니다.", layout: "lg:col-start-8 lg:col-span-4 lg:mt-24", frame: "aspect-[3/4]", speed: -16, tone: "blue" },
];

const label = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

/**
 * SECTION 04. Talent Exchange — "내가 가진 재능이 누군가에게는 배움의 시작입니다."
 * 매거진처럼 크기·높이가 다른 사진을 비대칭으로 배치하고, 스크롤에 따라 사진마다 다른 속도로 살짝 움직인다.
 * 각 사진은 실제 재능 찾기(분야 필터)로 연결된다.
 */
export function TalentExchange({ photos }: { photos: AboutPhotoSrc }) {
  const ref = useRef<HTMLElement>(null);
  useParallax(ref);

  return (
    <section ref={ref} aria-labelledby="exchange-title" className="overflow-hidden bg-surface py-24 md:py-40">
      <div className="page-container">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <LineReveal id="exchange-title" className="text-section" lines={["내가 가진 재능이", "누군가에게는 배움의 시작입니다."]} />
          <p className="max-w-xs text-body-lg text-fg-secondary lg:text-right">개발, 디자인, 영상, 음악, 외국어, 취미, 운동까지. 8개 분야의 한 시간이 오가요.</p>
        </div>

        <ul className="mt-16 grid grid-cols-1 gap-y-16 md:mt-24 lg:grid-cols-12 lg:gap-x-6 lg:gap-y-28">
          {STORIES.map((s, i) => (
            <li key={s.photo} className={cx("group/photo", s.layout, i % 2 ? "ml-[12%] lg:ml-0" : "mr-[12%] lg:mr-0")}>
              <div style={{ transform: `translateY(calc(var(--sy, 0) * ${s.speed}px))` }}>
                <Link href={talentSearchHref({ category: s.category })} className="block rounded-3xl" aria-label={`${label(s.category)} 재능 보러 가기`}>
                  <Photo name={s.photo} src={photos[s.photo]} icon={s.icon} tone={s.tone} className={cx("w-full", s.frame)} />
                </Link>
                <Reveal className="mt-5 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-body-sm font-bold text-point">{label(s.category)}</p>
                    <p className="mt-1.5 text-[19px] leading-snug font-bold tracking-[-0.02em] md:text-[22px]">{s.line}</p>
                  </div>
                  <Link
                    href={talentSearchHref({ category: s.category })}
                    tabIndex={-1}
                    aria-hidden
                    className="mt-1 flex size-11 shrink-0 items-center justify-center rounded-full border border-border transition-[background-color,border-color,color,transform] duration-300 group-hover/photo:rotate-45 group-hover/photo:border-transparent group-hover/photo:bg-point group-hover/photo:text-white"
                  >
                    <ArrowUpRight size={18} />
                  </Link>
                </Reveal>
              </div>
            </li>
          ))}
        </ul>

        {/* 나머지 분야 */}
        <Reveal className="mt-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-8 md:mt-32">
          <span className="mr-2 text-body-sm font-semibold text-fg-muted">다른 분야도 있어요</span>
          {CATEGORIES.filter((c) => !STORIES.some((s) => s.category === c.id)).map((c) => (
            <Link
              key={c.id}
              href={talentSearchHref({ category: c.id })}
              className="rounded-full border border-border px-4 py-2 text-body-md font-semibold transition-colors hover:border-point hover:text-point-strong"
            >
              {c.label}
            </Link>
          ))}
          <Link href="/talents" className="ml-auto inline-flex items-center gap-1 rounded-sm text-body-md font-semibold text-fg underline-offset-4 hover:underline">
            모든 재능 보기
            <ArrowUpRight size={16} aria-hidden />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
