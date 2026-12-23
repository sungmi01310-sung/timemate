"use client";

import Link from "next/link";
import { ChevronRight, Info, Lock, Wallet } from "lucide-react";
import { Skeleton } from "@/components/common";

/**
 * /my/coin 상단 지갑 카드 — 블루 그라데이션 + 블루·실버 코인 그래픽
 * 숫자는 walletStore(서버 GET /wallet/me) 값만 받는다. ready 전에는 숫자 대신 스켈레톤.
 * (공용 CoinCard 는 대시보드·홈이 쓰므로 건드리지 않고, 코인 페이지 전용으로 만든다)
 */
export function WalletHero({ balance, available, locked, ready }: { balance: number; available: number; locked: number; ready: boolean }) {
  return (
    <section
      aria-label="내 Time Coin 지갑"
      className="relative isolate overflow-hidden rounded-2xl bg-[linear-gradient(125deg,#1f3fb0_0%,#3867ed_48%,#5aa6f0_100%)] p-6 text-white md:p-8"
    >
      {/* 배경 격자 + 코인 그래픽 (장식) */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 opacity-[0.12] [background-image:linear-gradient(rgb(255_255_255/.6)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/.6)_1px,transparent_1px)] [background-size:32px_32px]" />
      <CoinStack className="pointer-events-none absolute -top-3 -right-5 -z-10 w-40 opacity-95 md:w-44 max-sm:opacity-45" />

      <p className="inline-flex items-center gap-1.5 text-body-sm font-semibold text-white/80">
        <Wallet size={16} aria-hidden />
        전체 보유 Time Coin
      </p>
      {ready ? (
        <p className="mt-2 text-[clamp(2.5rem,6vw,3.75rem)] leading-none font-bold tracking-tight">
          {balance}
          <span className="ml-2 text-[0.4em] font-semibold text-white/80">TC</span>
        </p>
      ) : (
        <Skeleton className="mt-3 h-14 w-40 bg-white/25" />
      )}

      <dl className="mt-6 grid max-w-sm grid-cols-2 gap-3">
        <div className="rounded-xl bg-white/14 px-4 py-3 backdrop-blur-sm">
          <dt className="text-caption text-white/80">사용 가능</dt>
          <dd className="mt-0.5 text-[1.375rem] font-bold">{ready ? `${available} TC` : "—"}</dd>
        </div>
        <div className="rounded-xl bg-white/14 px-4 py-3 backdrop-blur-sm">
          <dt className="inline-flex items-center gap-1 text-caption text-white/80">
            <Lock size={12} aria-hidden />
            잠금 (거래 확정)
          </dt>
          <dd className="mt-0.5 text-[1.375rem] font-bold">{ready ? `${locked} TC` : "—"}</dd>
        </div>
      </dl>

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href="/my/coin/history" className="inline-flex items-center gap-0.5 rounded-full bg-white px-4 py-2 text-body-sm font-bold text-point-strong transition-colors hover:bg-white/90">
          전체 내역
          <ChevronRight size={16} aria-hidden />
        </Link>
        <p className="inline-flex items-center gap-1 text-caption text-white/80">
          <Info size={13} aria-hidden />
          Time Coin 은 현금이 아니며 충전·환전·출금할 수 없어요.
        </p>
      </div>
    </section>
  );
}

/** 블루·실버 코인 3장 — 순수 SVG 장식 */
function CoinStack({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 200" className={className} aria-hidden>
      <defs>
        <linearGradient id="wh-silver" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#dfe6f1" />
          <stop offset="1" stopColor="#9fb0c8" />
        </linearGradient>
        <linearGradient id="wh-blue" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9fd2fb" />
          <stop offset="0.5" stopColor="#4d8ff2" />
          <stop offset="1" stopColor="#2347c2" />
        </linearGradient>
        <linearGradient id="wh-edge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7f8ea6" />
          <stop offset="1" stopColor="#56657d" />
        </linearGradient>
      </defs>
      {/* 뒤 실버 코인 */}
      <g transform="translate(150 70) rotate(-18)">
        <ellipse rx="54" ry="54" cy="7" fill="url(#wh-edge)" />
        <circle r="54" fill="url(#wh-silver)" />
        <circle r="41" fill="none" stroke="#b9c5d8" strokeWidth="3" />
        <text textAnchor="middle" dy="10" fontSize="30" fontWeight="800" fill="#7486a3">
          TC
        </text>
      </g>
      {/* 앞 블루 코인 */}
      <g transform="translate(92 118) rotate(10)">
        <ellipse rx="62" ry="62" cy="8" fill="#1a3596" />
        <circle r="62" fill="url(#wh-blue)" />
        <circle r="48" fill="none" stroke="rgb(255 255 255 / .55)" strokeWidth="3" />
        <text textAnchor="middle" dy="12" fontSize="36" fontWeight="800" fill="#ffffff">
          TC
        </text>
      </g>
      {/* 작은 실버 코인 */}
      <g transform="translate(200 160) rotate(24)">
        <ellipse rx="24" ry="24" cy="4" fill="url(#wh-edge)" />
        <circle r="24" fill="url(#wh-silver)" />
        <circle r="17" fill="none" stroke="#b9c5d8" strokeWidth="2" />
      </g>
    </svg>
  );
}
