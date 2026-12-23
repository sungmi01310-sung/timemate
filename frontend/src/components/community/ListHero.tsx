import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** 모임·챌린지 목록 상단 — 옅은 하늘 띠 + 큰 제목 (커뮤니티 전용) */
export function ListHero({ eyebrow, title, desc, action }: { eyebrow: string; title: string; desc: string; action: ReactNode }) {
  return (
    <section className="bg-sky-tint">
      <div className="page-container flex flex-col gap-6 py-10 md:flex-row md:items-end md:justify-between md:py-14">
        <div>
          <Link href="/community" className="mb-4 inline-flex items-center gap-0.5 text-body-sm font-semibold text-fg-muted hover:text-fg">
            <ChevronLeft size={16} aria-hidden />
            커뮤니티
          </Link>
          <p className="text-caption font-bold tracking-[0.16em] text-point uppercase">{eyebrow}</p>
          <h1 className="mt-3 text-[clamp(2rem,4.2vw,3.25rem)] leading-[1.15] font-bold tracking-tight text-balance">{title}</h1>
          <p className="mt-4 max-w-xl text-body-md text-fg-secondary text-pretty">{desc}</p>
        </div>
        <div className="shrink-0">{action}</div>
      </div>
    </section>
  );
}

/** 선택된 칩을 블루 그라데이션으로 (공용 Chip 은 그대로 두고 className 으로만 덮는다) */
export const chipActive = (on: boolean) => (on ? "border-transparent! bg-tab-active! text-white!" : undefined);
