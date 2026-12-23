"use client";

import { useCallback, useRef, useState } from "react";
import { Check, Lock } from "lucide-react";
import { CoinBody } from "@/components/home/CoinFlip";
import { cx } from "@/lib/format";
import { useScrollProgress } from "./scroll";

const STEPS = [
  { key: "earn", label: "적립", chip: "+1 TC", title: "1시간 나누면 1 TC", desc: "내 재능을 1시간 가르치고 거래가 완료되면, 1 Time Coin이 지갑에 쌓여요." },
  { key: "spend", label: "사용", chip: "−1 TC", title: "1 TC로 1시간 배우기", desc: "모은 코인으로 다른 사람의 재능을 신청해요. 필요한 코인은 재능 시간만큼이에요." },
  { key: "lock", label: "LOCK", chip: "잠금", title: "확정되면 안전하게 잠금", desc: "거래가 확정되면 신청한 사람의 코인이 잠겨요. 약속이 끝날 때까지 다른 곳에 쓸 수 없어요." },
  { key: "settle", label: "정산", chip: "정산 완료", title: "완료 확인 후 정산", desc: "양쪽이 완료를 확인하면 제공자에게 정산되고, 취소되면 정책에 따라 코인이 돌아와요." },
] as const;

/**
 * SECTION 03. Time Coin — "1 Hour = 1 Time Coin"
 * PC·태블릿: 섹션이 화면에 고정(sticky)된 채 스크롤하면 코인이 돌며 적립 → 사용 → LOCK → 정산 단계로 바뀐다.
 * 모바일: 고정 없이 코인 아래에 네 단계를 차례로 보여 준다. 동작 줄이기: 마지막 단계(정산)로 고정, 단계 목록은 모두 보임.
 */
export function CoinJourney() {
  const ref = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const onProgress = useCallback((p: number) => setStep(Math.min(STEPS.length - 1, Math.floor(p * STEPS.length * 0.999))), []);
  useScrollProgress(ref, { mode: "sticky", onProgress });

  const s = STEPS[step];
  return (
    <section ref={ref} aria-labelledby="journey-title" className="relative bg-gray-100 md:h-[320vh]">
      <div className="page-container grid grid-cols-1 items-center gap-12 py-24 md:sticky md:top-(--header-h) md:h-[calc(100svh-var(--header-h))] md:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] md:py-0">
        {/* 왼쪽: 제목과 단계 */}
        <div>
          <h2 id="journey-title" className="text-section">
            1 Hour
            <br />= <span className="text-point">1 Time Coin</span>
          </h2>
          <p className="mt-4 max-w-md text-body-lg text-fg-secondary">시간이 코인이 되고, 코인이 다시 누군가의 시간이 되는 과정이에요.</p>

          <ol className="relative mt-10 border-l border-border pl-6 md:mt-12">
            {/* 진행 막대 */}
            <span
              aria-hidden
              className="absolute top-0 -left-px hidden w-0.5 origin-top bg-point transition-[height] duration-500 md:block"
              style={{ height: `${((step + 1) / STEPS.length) * 100}%` }}
            />
            {STEPS.map((x, i) => (
              <li
                key={x.key}
                aria-current={i === step ? "step" : undefined}
                className={cx("py-3.5 transition-opacity duration-500 md:py-4", i === step ? "opacity-100" : "md:opacity-30")}
              >
                <p className="flex items-center gap-2 text-body-sm font-bold text-point">
                  <span className="tabular-nums">0{i + 1}</span> {x.label}
                </p>
                <p className="mt-1 text-[20px] font-bold tracking-[-0.02em] md:text-[24px]">{x.title}</p>
                <p className="mt-1.5 max-w-md text-body-md text-fg-secondary">{x.desc}</p>
              </li>
            ))}
          </ol>
        </div>

        {/* 오른쪽: 코인 무대 (장식, 단계 정보는 왼쪽 목록에 있음) */}
        <div aria-hidden className="relative order-first mx-auto aspect-square w-[min(78vw,460px)] md:order-none md:w-[min(40vw,520px)]">
          {/* 진행 고리 */}
          <svg viewBox="0 0 200 200" className="absolute inset-0 size-full -rotate-90">
            <circle cx="100" cy="100" r="94" fill="none" stroke="#dfe6f5" strokeWidth="1.5" />
            <circle
              cx="100"
              cy="100"
              r="94"
              fill="none"
              stroke="url(#journey-ring)"
              strokeWidth="3"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - (step + 1) / STEPS.length}
              className="transition-[stroke-dashoffset] duration-700 ease-out"
            />
            <defs>
              <linearGradient id="journey-ring" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#60B8F2" />
                <stop offset="1" stopColor="#3867ED" />
              </linearGradient>
            </defs>
          </svg>

          {/* LOCK 단계: 점선 고리 */}
          <span
            className={cx(
              "absolute inset-[13%] rounded-full border-2 border-dashed border-point/50 transition-[opacity,transform] duration-500",
              step === 2 ? "scale-100 opacity-100" : "scale-90 opacity-0",
            )}
          />

          {/* 코인: 단계마다 반 바퀴씩 (앞면 1 TC ⇄ 뒷면 1시간) */}
          <div className="absolute inset-[20%] [perspective:1200px]">
            <span className="absolute inset-x-[14%] -bottom-[10%] h-[14%] rounded-[50%] bg-[radial-gradient(closest-side,rgb(36_64_150/0.25),transparent)] blur-md" />
            <div
              className="absolute inset-0 [transform-style:preserve-3d]"
              style={{
                transform: `rotateY(${(step % 2 === 0 ? 180 : 0) + step * 360 - 16}deg) rotateX(8deg) translateY(${step === 1 ? -12 : 0}px)`,
                transition: "transform 1100ms cubic-bezier(0.3, 1.2, 0.4, 1)",
              }}
            >
              <CoinBody />
            </div>
          </div>

          {/* 단계 표시 */}
          <span className="absolute top-[4%] left-1/2 -translate-x-1/2 rounded-full bg-white px-4 py-2 text-body-sm font-bold text-point-strong shadow-md">
            <span key={s.key} className="inline-flex animate-rise items-center gap-1.5">
              {step === 2 && <Lock size={14} />}
              {step === 3 && <Check size={14} />}
              {s.chip}
            </span>
          </span>
        </div>
      </div>
    </section>
  );
}
