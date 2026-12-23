"use client";

import { useAuthStore } from "@/store/authStore";
import { HomeHero } from "./HomeHero";
import { BrandStory } from "./BrandStory";
import { TimeCoinSection } from "./TimeCoinSection";
import { TalentDiscovery } from "./TalentDiscovery";
import { CategoryIndex } from "./CategoryIndex";
import { CommunityEditorial } from "./CommunityEditorial";
import { RecentActivity } from "./RecentActivity";
import { HomeCta } from "./HomeCta";

/**
 * 메인 페이지 (2026.12 디자인 리뉴얼)
 *   01 Main Visual → 02 Brand Story(공개 통계) → 03 Time Coin(내 지갑) → 04 Talent Discovery(추천·인기)
 *   → 05 Category → 06 Community → (회원) 최근 활동 → 07 CTA
 * 섹션마다 배치를 다르게 하고, 블루 그라데이션은 메인 비주얼·핵심 브랜드 요소에만 쓴다.
 * 데이터는 모두 실제 API (재능·통계·지갑·커뮤니티). 화면은 표시만 하고 계산·변경은 백엔드가 한다.
 */
export function HomePage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="bg-surface">
      <HomeHero />
      <BrandStory />
      <TimeCoinSection />
      <TalentDiscovery />
      <CategoryIndex />
      <CommunityEditorial />
      {user && (
        <div className="page-container pt-24 md:pt-32">
          <RecentActivity userId={user.id} />
        </div>
      )}
      <HomeCta />
    </div>
  );
}
