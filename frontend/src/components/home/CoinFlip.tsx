"use client";

import { useState } from "react";
import { cx } from "@/lib/format";

const EDGE_LAYERS = 14; // 동전 두께 (1px 원판을 겹쳐 옆면을 만든다)

/**
 * 3D Time Coin — 앞면 "1 TC", 뒷면 "1 시간".
 * 스스로 천천히 뒤집히며(시간 ⇄ 코인) 교환을 보여 주고, 누르면 바로 반 바퀴 뒤집힌다.
 * 부모가 --mx/--my(포인터)를 주면 그쪽으로 살짝 기운다. 동작 줄이기 설정이면 자동 회전은 멈춘다.
 */
export function CoinFlip({ className }: { className?: string }) {
  const [turns, setTurns] = useState(0);
  return (
    <button
      type="button"
      onClick={() => setTurns((t) => t + 1)}
      aria-label={turns % 2 ? "Time Coin 뒷면: 1시간. 눌러서 뒤집기" : "Time Coin 앞면: 1 TC. 눌러서 뒤집기"}
      className={cx("group relative aspect-square cursor-pointer rounded-full [perspective:1200px]", className)}
    >
      {/* 그림자 */}
      <span aria-hidden className="absolute inset-x-[14%] -bottom-[8%] h-[14%] rounded-[50%] bg-[radial-gradient(closest-side,rgb(36_64_150/0.28),transparent)] blur-md" />
      <span
        aria-hidden
        className="absolute inset-0 [transform-style:preserve-3d]"
        style={{
          transform: `rotateY(calc(${turns * 180}deg + var(--mx, 0) * 16deg)) rotateX(calc(var(--my, 0) * -12deg))`,
          transition: "transform 900ms cubic-bezier(0.3, 1.3, 0.4, 1)",
        }}
      >
        <span className="absolute inset-0 animate-[coin-sway_7s_ease-in-out_infinite] [transform-style:preserve-3d] group-hover:[animation-play-state:paused]">
          <CoinBody />
        </span>
      </span>
    </button>
  );
}

/** 동전 몸체(옆면 + 앞면 1 TC + 뒷면 1시간). 회전은 바깥 요소가 정한다 — 서비스 소개 페이지에서도 재사용 */
export function CoinBody() {
  return (
    <>
    {/* 옆면 */}
    {Array.from({ length: EDGE_LAYERS }, (_, i) => (
      <span
        key={i}
        className="absolute inset-0 rounded-full bg-[linear-gradient(135deg,#2c50c8,#4f8ff0_45%,#2a4cc0)]"
        style={{ transform: `translateZ(${i - EDGE_LAYERS / 2}px)` }}
      />
    ))}
    {/* 앞면: 1 TC */}
    <Face style={{ transform: `translateZ(${EDGE_LAYERS / 2}px)` }} className="bg-[radial-gradient(circle_at_30%_25%,#ffffff_0%,#cfe8fd_14%,#77bdf4_44%,#3d6fee_78%,#2b4fc6_100%)]">
      <span className="text-[38cqw] leading-none font-extrabold tracking-[-0.06em] text-white drop-shadow-[0_4px_10px_rgb(20_40_140/0.35)]">1</span>
      <span className="mt-[2cqw] text-[10cqw] font-bold tracking-[0.12em] text-white/90">TC</span>
    </Face>
    {/* 뒷면: 1 시간 */}
    <Face style={{ transform: `rotateY(180deg) translateZ(${EDGE_LAYERS / 2}px)` }} className="bg-[radial-gradient(circle_at_30%_25%,#ffffff_0%,#e3f3fe_18%,#9bd5f8_50%,#5aa9ef_82%,#3d7ee9_100%)]">
      <svg viewBox="0 0 40 40" className="mb-[3cqw] size-[24cqw]" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round">
        <circle cx="20" cy="20" r="16" />
        <path d="M20 10v10l7 4" />
      </svg>
      <span className="text-[13cqw] leading-none font-extrabold tracking-[-0.04em] text-white">1시간</span>
    </Face>
    </>
  );
}

function Face({ className, style, children }: { className: string; style: React.CSSProperties; children: React.ReactNode }) {
  return (
    <span
      className={cx(
        "absolute inset-0 flex flex-col items-center justify-center rounded-full [container-type:inline-size] [backface-visibility:hidden]",
        "shadow-[inset_0_0_0_6px_rgb(255_255_255/0.35),inset_-14px_-20px_40px_rgb(20_40_140/0.3),inset_12px_14px_30px_rgb(255_255_255/0.5)]",
        className,
      )}
      style={style}
    >
      {/* 안쪽 각인 테두리 */}
      <span className="pointer-events-none absolute inset-[9%] rounded-full border border-dashed border-white/50" />
      {children}
    </span>
  );
}
