import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { AboutHero } from "@/components/about/AboutHero";
import { Philosophy } from "@/components/about/Philosophy";
import { CoinJourney } from "@/components/about/CoinJourney";
import { TalentExchange } from "@/components/about/TalentExchange";
import { ExchangeFlow } from "@/components/about/ExchangeFlow";
import { CommunityPanels } from "@/components/about/CommunityPanels";
import { FinalCta } from "@/components/about/FinalCta";
import { ABOUT_PHOTOS, type AboutPhotoKey, type AboutPhotoSrc } from "@/components/about/photos";

export const metadata: Metadata = {
  title: "서비스 소개",
  description: "당신의 시간이, 누군가의 가능성이 됩니다. 돈이 아닌 시간으로 재능을 나누는 플랫폼, TIMEMATE.",
};

/** public/images/about 에 실제 사진 파일이 있는 것만 경로를 넘긴다 (빌드할 때 확인 → 없는 파일은 요청하지 않음) */
function resolvePhotos(): AboutPhotoSrc {
  const dir = join(process.cwd(), "public", "images", "about");
  return Object.fromEntries(
    (Object.keys(ABOUT_PHOTOS) as AboutPhotoKey[]).map((k) => [k, existsSync(join(dir, ABOUT_PHOTOS[k].file)) ? `/images/about/${ABOUT_PHOTOS[k].file}` : null]),
  ) as AboutPhotoSrc;
}

/**
 * 서비스 소개 페이지 (/onboarding) — 2026.12 디자인 리뉴얼
 * 01 Brand Hero → 02 Brand Philosophy → 03 Time Coin → 04 Talent Exchange → 05 How It Works → 06 Community → 07 Final CTA
 * (main) 그룹 → 공통 Header/Footer, 비회원 접근 가능.
 */
export default function AboutPage() {
  const photos = resolvePhotos();
  return (
    <div className="bg-surface">
      <AboutHero />
      <Philosophy photos={photos} />
      <CoinJourney />
      <TalentExchange photos={photos} />
      <ExchangeFlow />
      <CommunityPanels photos={photos} />
      <FinalCta />
    </div>
  );
}
