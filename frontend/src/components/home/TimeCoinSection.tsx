"use client";

import Link from "next/link";
import { useRef } from "react";
import { ArrowRight, Lock } from "lucide-react";
import { Reveal, Skeleton } from "@/components/common";
import { useAuthStore } from "@/store/authStore";
import { useWallet } from "@/store/walletStore";
import { CoinFlip } from "./CoinFlip";
import { CountUp, useParallax } from "./motion";

const STEPS = [
  { title: "1시간 나누면 1 TC 적립", desc: "내 재능을 1시간 가르치면, 거래가 끝나는 순간 1 Time Coin이 쌓여요." },
  { title: "1 TC로 1시간 배우기", desc: "모은 코인으로 배우고 싶던 다른 사람의 재능을 신청해요." },
  { title: "거래 중에는 안전하게 잠금", desc: "거래가 확정되면 코인은 잠겨 있다가, 완료되면 정산되고 취소되면 돌아와요." },
];

/**
 * SECTION 03. Time Coin — "1시간 = 1 Time Coin"
 * 문장 사이에 3D 코인을 끼워 시간과 코인의 교환을 보여 준다.
 * 회원: 서버 지갑(GET /wallet/me) 값과 코인 내역 이동. 화면은 표시만 하고 잔액 계산·변경은 하지 않는다.
 */
export function TimeCoinSection() {
  const ref = useRef<HTMLElement>(null);
  useParallax(ref);

  return (
    <section ref={ref} aria-labelledby="coin-title" className="relative isolate overflow-hidden bg-surface py-24 md:py-36">
      <div aria-hidden className="absolute top-1/4 right-[-10%] -z-10 size-[44vw] max-w-[620px] rounded-full bg-[radial-gradient(circle,rgb(96_184_242/0.22),transparent_66%)] blur-2xl" />

      <div className="page-container">
        {/* 문장 사이에 코인(버튼)을 끼우므로, 제목은 화면 낭독기용으로 따로 둔다 */}
        <h2 id="coin-title" className="sr-only">
          1시간 = 1 Time Coin
        </h2>
        <div className="flex flex-col items-center justify-center gap-6 text-center text-statement md:flex-row md:gap-8">
          <Reveal as="span" className="block">
            <span aria-hidden>1시간</span>
          </Reveal>
          <CoinFlip className="w-40 shrink-0 md:w-52 lg:w-60" />
          <Reveal as="span" delay={120} className="block">
            <span aria-hidden>
              <span className="text-point">=</span> 1 Time Coin
            </span>
          </Reveal>
        </div>
        <p className="mt-6 text-center text-body-sm text-fg-muted">코인을 눌러 뒤집어 보세요.</p>

        <div className="mt-16 grid grid-cols-1 gap-12 md:mt-24 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-20">
          <ol className="border-t border-fg">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.title} delay={i * 90} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 border-b border-border py-7 md:grid-cols-[5rem_minmax(0,1fr)] md:py-9">
                <span className="text-body-lg font-bold text-point tabular-nums md:text-h2">0{i + 1}</span>
                <div>
                  <p className="text-[20px] font-bold tracking-[-0.02em] md:text-[26px]">{s.title}</p>
                  <p className="mt-2 text-body-md text-fg-secondary md:text-body-lg">{s.desc}</p>
                </div>
              </Reveal>
            ))}
          </ol>
          <Reveal delay={150}>
            <WalletPanel />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function WalletPanel() {
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const wallet = useWallet(user?.id);

  if (!user) {
    return (
      <div className="flex h-full flex-col justify-between gap-10 rounded-3xl bg-gray-100 p-7 md:p-9">
        <div>
          <p className="text-body-sm font-semibold text-fg-muted">처음이신가요?</p>
          <p className="mt-3 text-[26px] leading-snug font-bold tracking-[-0.03em]">
            가입하고 내 재능으로
            <br />첫 Time Coin을 모아보세요.
          </p>
        </div>
        {status === "loading" ? (
          <Skeleton className="h-12 w-full" />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Link href="/signup" className="inline-flex h-12 items-center gap-2 rounded-full bg-navy px-6 font-semibold text-white transition-colors hover:bg-point">
              회원가입
              <ArrowRight size={16} aria-hidden />
            </Link>
            <Link href="/login" className="inline-flex h-12 items-center rounded-full border border-border-strong px-6 font-semibold transition-colors hover:border-fg">
              로그인
            </Link>
          </div>
        )}
      </div>
    );
  }

  return (
    <section aria-label="나의 Time Coin" aria-busy={!wallet.ready || undefined} className="flex h-full flex-col justify-between gap-8 rounded-3xl bg-navy p-7 text-white md:p-9">
      <div className="flex items-center justify-between gap-3">
        <p className="text-body-sm font-semibold text-white/70">
          <span className="text-white">{user.nickname}</span>님의 Time Coin
        </p>
        <Link href="/my/coin" className="rounded-sm text-body-sm font-semibold text-white/70 transition-colors hover:text-sub">
          지갑
        </Link>
      </div>

      {wallet.error ? (
        <div>
          <p className="text-h3">지갑 정보를 불러오지 못했어요</p>
          <button type="button" className="mt-2 text-body-sm font-semibold text-sub underline" onClick={() => void wallet.refresh()}>
            다시 불러오기
          </button>
        </div>
      ) : !wallet.ready ? (
        <div>
          <Skeleton inverse className="h-16 w-40" />
          <Skeleton inverse className="mt-6 h-12 w-full" />
        </div>
      ) : (
        <div>
          <p className="flex items-end gap-2 leading-none">
            <CountUp value={wallet.balance} className="text-[72px] font-extrabold tracking-[-0.05em] text-sub md:text-[88px]" />
            <span className="mb-3 text-h3 font-bold">TC</span>
          </p>
          <dl className="mt-7 grid grid-cols-2 border-t border-white/15 pt-5">
            <div>
              <dt className="text-caption text-white/60">사용 가능</dt>
              <dd className="mt-1 text-h3 font-bold">{wallet.available} TC</dd>
            </div>
            <div>
              <dt className="inline-flex items-center gap-1 text-caption text-white/60">
                <Lock size={12} aria-hidden />
                잠금 (거래 확정)
              </dt>
              <dd className="mt-1 text-h3 font-bold">{wallet.locked} TC</dd>
            </div>
          </dl>
        </div>
      )}

      <Link
        href="/my/coin/history"
        className="group inline-flex items-center justify-between rounded-full bg-white/10 py-2 pr-2 pl-5 font-semibold transition-colors hover:bg-white/15"
      >
        코인 내역 보기
        <span className="flex size-9 items-center justify-center rounded-full bg-point transition-transform duration-300 group-hover:translate-x-0.5">
          <ArrowRight size={16} aria-hidden />
        </span>
      </Link>
    </section>
  );
}
