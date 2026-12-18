import { Suspense } from "react";
import type { Metadata } from "next";
import { ChallengeListPage } from "@/components/community/ChallengeListPage";

export const metadata: Metadata = {
  title: "성장 챌린지",
  description: "매일의 성장을 기록하고 메이트들과 함께 목표를 달성해 보세요.",
};

export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <ChallengeListPage />
    </Suspense>
  );
}
