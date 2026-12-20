import { Suspense } from "react";
import type { Metadata } from "next";
import { StatsPage } from "@/components/stats/StatsPage";

export const metadata: Metadata = { title: "성장 통계" };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[40vh]" aria-busy="true" />}>
      <StatsPage />
    </Suspense>
  );
}
