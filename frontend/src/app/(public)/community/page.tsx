import { Suspense } from "react";
import type { Metadata } from "next";
import { CommunityHome } from "@/components/community/CommunityHome";

export const metadata: Metadata = {
  title: "커뮤니티",
  description: "새로운 배움과 경험을 공유하고 나와 같은 관심사를 가진 메이트를 만나보세요.",
};

/** 비회원도 열람 가능 — 조건은 URL(useSearchParams)에서 읽으므로 Suspense 필요 */
export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <CommunityHome />
    </Suspense>
  );
}
