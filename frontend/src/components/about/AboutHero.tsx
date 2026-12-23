"use client";

import { useRef } from "react";
import { useParallax } from "@/components/home/motion";

/**
 * SECTION 01. Brand Hero — "당신의 시간이, 누군가의 가능성이 됩니다."
 * 비대칭으로 어긋난 세 줄의 대형 타이포 + 두 개의 구(나의 시간 · 누군가의 시간)와 그 둘을 잇는 궤도.
 * 스크롤하면 두 구가 서로를 향해 다가가고 궤도가 돈다(--sy). 장식 그래픽은 aria-hidden.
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

      {/* 브랜드 오브젝트 */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        {/* 궤도: 두 구를 잇는 기울어진 타원, 스크롤에 따라 회전 */}
        {/* 바깥 요소 = 등장 애니메이션, 안쪽 요소 = 스크롤 연동 (transform 이 서로 덮어쓰지 않도록 분리) */}
        <div className="intro absolute top-[4%] right-[-30%] w-[150vw] max-w-[1500px] [--d:200ms] md:top-[-6%] md:right-[-8%] md:w-[92vw]">
        <svg
          viewBox="0 0 1000 1000"
          className="w-full"
          style={{ transform: "rotate(calc(-14deg + var(--sy, 0) * 22deg))", transition: "transform 500ms cubic-bezier(0.2,0.7,0.1,1)" }}
        >
          <defs>
            <linearGradient id="about-orbit" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#3867ED" stopOpacity="0.9" />
              <stop offset="0.5" stopColor="#60B8F2" stopOpacity="0.7" />
              <stop offset="1" stopColor="#60B8F2" stopOpacity="0" />
            </linearGradient>
          </defs>
          <ellipse cx="500" cy="500" rx="470" ry="200" fill="none" stroke="url(#about-orbit)" strokeWidth="3" />
          <ellipse cx="500" cy="500" rx="400" ry="160" fill="none" stroke="#3867ED" strokeOpacity="0.12" strokeWidth="1.5" strokeDasharray="4 10" />
        </svg>
        </div>

        {/* 큰 구: 나의 시간 */}
        <div className="intro absolute top-[6%] right-[-18%] aspect-square w-[78vw] max-w-[560px] [--d:100ms] md:top-[8%] md:right-[6%] md:w-[38vw]">
          <div className="size-full" style={{ transform: "translate(calc(var(--sy, 0) * 60px), calc(var(--sy, 0) * -90px))" }}>
          <div className="relative size-full animate-float rounded-full bg-[radial-gradient(circle_at_32%_26%,#ffffff_0%,#d7ecfd_14%,#7cc4f5_40%,#3f72ee_72%,#2847b8_100%)] shadow-[inset_-30px_-44px_90px_rgb(20_40_140/0.4),inset_26px_28px_60px_rgb(255_255_255/0.55),0_60px_120px_-40px_rgb(56_103_237/0.6)]">
            <div className="absolute top-[12%] left-[20%] h-[20%] w-[32%] -rotate-[24deg] rounded-full bg-white/55 blur-lg" />
          </div>
          </div>
        </div>

        {/* 작은 구: 누군가의 시간 — 스크롤하면 큰 구 쪽으로 다가간다 */}
        <div className="intro absolute bottom-[30%] left-[58%] aspect-square w-[30vw] max-w-[260px] [--d:300ms] md:bottom-[16%] md:left-[44%] md:w-[17vw]">
          <div className="size-full" style={{ transform: "translate(calc(var(--sy, 0) * -140px), calc(var(--sy, 0) * 120px))" }}>
          <div className="size-full animate-float-alt rounded-full bg-[radial-gradient(circle_at_32%_26%,#ffffff_0%,#e3f3fe_20%,#9bd5f8_52%,#5aa9ef_86%,#3d7ee9_100%)] shadow-[inset_-16px_-22px_44px_rgb(20_40_140/0.28),inset_14px_14px_30px_rgb(255_255_255/0.6),0_40px_80px_-30px_rgb(56_103_237/0.5)]" />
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
