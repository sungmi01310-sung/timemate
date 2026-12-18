import { Suspense } from "react";
import type { Metadata } from "next";
import { ChallengeDetailPage } from "@/components/community/ChallengeDetailPage";

export const metadata: Metadata = { title: "챌린지" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <ChallengeDetailPage />
    </Suspense>
  );
}
