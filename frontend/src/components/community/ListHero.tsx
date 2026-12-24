import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { BrandImage } from "@/lib/brandImages";

/**
 * 모임·챌린지 목록 상단 — 옅은 하늘 띠 + 페이지 제목 (커뮤니티 홈의 큰 배너와 겹치지 않게 서비스 페이지 크기로)
 * STEP 18: 비대칭 — 왼쪽 제목·설명·버튼, 오른쪽은 활동 사진이 띠 끝까지 붙는다(태블릿 이상).
 * 모바일은 사진을 위에 따로 두어 글자가 인물을 가리지 않는다. 사진은 AI 예시 이미지(실제 모임·참여자 아님).
 */
export function ListHero({ title, desc, action, image }: { title: string; desc: string; action: ReactNode; image?: BrandImage }) {
  return (
    <section className="relative overflow-hidden bg-sky-tint">
      {image && (
        <div className="relative aspect-[5/2] w-full md:absolute md:inset-y-0 md:right-0 md:aspect-auto md:w-[44%] lg:w-[48%]">
          <Image src={image.src} alt={image.alt} fill placeholder="blur" sizes="(min-width: 768px) 48vw, 100vw" className="object-cover" />
        </div>
      )}
      <div className="page-container relative py-8 md:py-12 lg:py-16">
        <div className={image ? "md:max-w-[52%] lg:max-w-[48%]" : undefined}>
          <Link href="/community" className="mb-4 inline-flex items-center gap-0.5 text-body-sm font-semibold text-fg-muted hover:text-fg">
            <ChevronLeft size={16} aria-hidden />
            커뮤니티
          </Link>
          <h1 className="text-page-title text-balance">{title}</h1>
          <p className="mt-2 max-w-xl text-body-md text-fg-secondary text-pretty">{desc}</p>
          <div className="mt-6">{action}</div>
        </div>
      </div>
    </section>
  );
}

/** 선택된 칩을 블루 그라데이션으로 (공용 Chip 은 그대로 두고 className 으로만 덮는다) */
export const chipActive = (on: boolean) => (on ? "border-transparent! bg-tab-active! text-white!" : undefined);
