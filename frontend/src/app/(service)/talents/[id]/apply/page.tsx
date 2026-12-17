import { Suspense } from "react";
import type { Metadata } from "next";
import { ApplyFlow } from "@/components/talents/apply/ApplyFlow";

export const metadata: Metadata = { title: "재능 신청" };

/** 재능 신청 (로그인 필요 — (service) 레이아웃) */
export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <ApplyFlow />
    </Suspense>
  );
}
