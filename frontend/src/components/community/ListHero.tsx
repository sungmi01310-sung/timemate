import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/**
 * 모임·챌린지 목록 상단 — 옅은 하늘 띠 + 페이지 제목 (커뮤니티 홈의 큰 배너와 겹치지 않게 서비스 페이지 크기로)
 * image: 오른쪽 장식 배너 (태블릿 이상에서만, 장식이므로 alt 없음). 제목·버튼은 텍스트 그대로.
 */
export function ListHero({ title, desc, action, image }: { title: string; desc: string; action: ReactNode; image?: string }) {
  return (
    <section className="bg-sky-tint">
      <div className="page-container flex flex-col gap-6 py-8 md:flex-row md:items-end md:justify-between md:py-10">
        <div>
          <Link href="/community" className="mb-4 inline-flex items-center gap-0.5 text-body-sm font-semibold text-fg-muted hover:text-fg">
            <ChevronLeft size={16} aria-hidden />
            커뮤니티
          </Link>
          <h1 className="text-page-title text-balance">{title}</h1>
          <p className="mt-2 max-w-xl text-body-md text-fg-secondary text-pretty">{desc}</p>
        </div>
        <div className="flex shrink-0 items-end gap-6">
          {image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={image}
              alt=""
              aria-hidden
              width={883}
              height={439}
              className="hidden aspect-[2/1] w-56 rounded-2xl object-cover shadow-sm md:block lg:w-72"
            />
          )}
          {action}
        </div>
      </div>
    </section>
  );
}

/** 선택된 칩을 블루 그라데이션으로 (공용 Chip 은 그대로 두고 className 으로만 덮는다) */
export const chipActive = (on: boolean) => (on ? "border-transparent! bg-tab-active! text-white!" : undefined);
