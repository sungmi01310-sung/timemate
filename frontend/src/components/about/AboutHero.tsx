"use client";

import { useRef } from "react";
import Image from "next/image";
import { BRAND } from "@/lib/brandImages";
import { useParallax } from "@/components/home/motion";

/**
 * SECTION 01. Brand Hero — "당신의 시간이, 누군가의 가능성이 됩니다."
 * 비대칭으로 어긋난 세 줄의 대형 타이포 + 오른쪽으로 크게 걸친 블루 연결 그래픽(STEP 18 이미지 패키지).
 * 스크롤하면 그래픽이 살짝 떠오른다(--sy). 장식 그래픽은 aria-hidden.
 */
export function AboutHero() {
  const ref = useRef<HTMLElement>(null);
  useParallax(ref);

  return (
    <section
      ref={ref}
      aria-labelledby="about-hero-title"
      className="relative isolate flex min-h-[min(calc(100svh-var(--header-h)),940px)] flex-col overflow-hidden bg-surface md:min-h-[clamp(720px,calc(100svh-var(--header-h)),960px)]"
    >
      {/* 배경 빛 */}
      <div aria-hidden className="absolute top-[-20%] right-[-10%] -z-20 size-[80vw] max-w-[1200px] rounded-full bg-[radial-gradient(circle,rgb(96_184_242/0.2),transparent_62%)]" />

      {/* 브랜드 그래픽 (STEP 18, about/hero-brand) — 오른쪽으로 크게 걸치고, 스크롤하면 살짝 떠오른다(--sy). 장식이므로 alt 없음 */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="intro absolute top-[2%] right-[-38%] w-[150vw] [--d:100ms] md:top-[6%] md:right-[-10%] md:w-[86vw] md:max-w-[1500px]">
          <div style={{ transform: "translateY(calc(var(--sy, 0) * -80px))", transition: "transform 500ms cubic-bezier(0.2,0.7,0.1,1)" }}>
            <Image src={BRAND.aboutHero.src} alt="" loading="eager" fetchPriority="high" placeholder="blur" sizes="(min-width: 768px) 86vw, 150vw" className="h-auto w-full mix-blend-multiply [mask-image:radial-gradient(ellipse_68%_72%_at_58%_50%,#000_52%,transparent_100%)]" />
          </div>
        </div>
      </div>

      <div className="page-container relative z-10 flex flex-1 flex-col justify-between pt-[64vw] pb-10 md:pt-24 md:pb-14">
        <h1 id="about-hero-title" className="text-[clamp(2.75rem,8.6vw,8.5rem)] leading-[1.02] font-extrabold tracking-[-0.055em]">
          <span className="intro block [--d:0ms]">당신의 시간이,</span>
          <span className="intro block pl-[12vw] [--d:120ms] md:pl-[20vw]">누군가의</span>
          <span className="intro block pl-[4vw] [--d:240ms] md:pl-[7vw]">
            <span className="text-brand-gradient">가능성</span>이 됩니다.
          </span>
        </h1>

        <div className="intro mt-12 flex flex-col gap-6 [--d:420ms] md:flex-row md:items-end md:justify-between">
          <p className="max-w-md text-body-lg text-fg-secondary md:text-[18px]">
            TIMEMATE는 돈이 아닌 시간으로 재능을 나누는 플랫폼입니다. 한 사람의 한 시간이 다른 사람의 배움으로 이어지도록 연결합니다.
          </p>
          <p className="flex items-center gap-3 text-body-sm font-semibold text-fg-muted" aria-hidden>
            <span className="relative block h-12 w-px overflow-hidden bg-border">
              <span className="absolute inset-x-0 top-0 h-1/2 animate-[scroll-cue_1.8s_ease-in-out_infinite] bg-point" />
            </span>
            스크롤해서 둘러보기
          </p>
        </div>
      </div>
    </section>
  );
}
