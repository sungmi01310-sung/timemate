"use client";

import Link from "next/link";
import { useRef } from "react";
import { ArrowRight, CalendarCheck, Coins, Handshake, MessagesSquare, Search, type LucideIcon } from "lucide-react";
import { Reveal } from "@/components/common";
import { LineReveal } from "@/components/home/motion";
import { cx } from "@/lib/format";
import { useScrollProgress } from "./scroll";

const FLOW: { icon: LucideIcon; title: string; desc: string; link?: { href: string; label: string } }[] = [
  { icon: Search, title: "재능 발견", desc: "8개 분야에서 배우고 싶은 재능을 찾아요. 검색과 필터로 지역, 진행 방식까지 골라 볼 수 있어요.", link: { href: "/talents", label: "재능 찾기" } },
  { icon: CalendarCheck, title: "재능 신청", desc: "제공자가 열어 둔 시간 중 원하는 날짜를 골라 신청해요. 필요한 코인은 재능 시간만큼이에요." },
  { icon: MessagesSquare, title: "채팅 및 일정 조율", desc: "신청이 수락되면 1:1 채팅방이 열려요. 실시간으로 대화하며 세부 일정과 준비물을 맞춰요.", link: { href: "/chat", label: "채팅 보기" } },
  { icon: Handshake, title: "재능 교환", desc: "거래를 확정하면 코인이 잠기고, 약속한 시간에 온라인이나 오프라인으로 만나 재능을 나눠요." },
  { icon: Coins, title: "Time Coin 정산", desc: "서로 완료를 확인하면 제공자에게 코인이 정산돼요. 교환 후기도 남길 수 있어요.", link: { href: "/my/coin", label: "내 지갑 보기" } },
];

/**
 * SECTION 05. How It Works — 다섯 단계를 하나의 선으로 잇는 스토리텔링.
 * 가운데 세로선이 스크롤만큼 그려지고(--p), 단계는 좌우로 번갈아 놓인다. 모바일은 왼쪽 선 하나에 차례로.
 */
export function ExchangeFlow() {
  const listRef = useRef<HTMLOListElement>(null);
  useScrollProgress(listRef, { start: 0.7, end: 0.5 });

  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-(--header-h) bg-surface py-24 md:py-40">
      <div className="page-container">
        <LineReveal id="how-title" className="text-section md:text-center" lines={["재능 교환은", "이렇게 이어집니다."]} />

        <ol ref={listRef} className="relative mx-auto mt-16 max-w-5xl md:mt-24">
          {/* 선: 회색 바탕 + 스크롤만큼 채워지는 블루 */}
          <span aria-hidden className="absolute top-2 bottom-2 left-5 w-px bg-border md:left-1/2" />
          <span
            aria-hidden
            className="absolute top-2 bottom-2 left-5 w-0.5 origin-top -translate-x-[0.5px] bg-[linear-gradient(to_bottom,#60b8f2,#3867ed)] md:left-1/2"
            style={{ transform: "scaleY(var(--p, 1))" }}
          />

          {FLOW.map((f, i) => {
            const right = i % 2 === 1;
            const Icon = f.icon;
            return (
              <li key={f.title} className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-6 pb-16 last:pb-0 md:grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] md:gap-x-10 md:pb-24">
                {/* 선 위의 점 */}
                <Reveal className="relative z-10 row-span-2 md:col-start-2 md:row-start-1 md:flex md:justify-center">
                  <span className="flex size-10 items-center justify-center rounded-full bg-white text-point ring-1 ring-border md:size-14">
                    <Icon size={20} aria-hidden />
                  </span>
                </Reveal>

                <Reveal delay={80} className={cx("md:row-start-1", right ? "md:col-start-3" : "md:col-start-1 md:text-right")}>
                  <p className="text-[clamp(3rem,6vw,5.5rem)] leading-none font-extrabold tracking-[-0.05em] text-transparent [-webkit-text-stroke:1.5px_#cdd1d7]">
                    {String(i + 1).padStart(2, "0")}
                  </p>
                  <h3 className="mt-3 text-[24px] font-bold tracking-[-0.03em] md:text-[32px]">{f.title}</h3>
                  <p className={cx("mt-3 max-w-sm text-body-lg text-fg-secondary", !right && "md:ml-auto")}>{f.desc}</p>
                  {f.link && (
                    <Link href={f.link.href} className="group mt-5 inline-flex items-center gap-1.5 rounded-sm text-body-md font-semibold text-point-strong">
                      {f.link.label}
                      <ArrowRight size={16} aria-hidden className="transition-transform duration-300 group-hover:translate-x-1" />
                    </Link>
                  )}
                </Reveal>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
