import { Suspense } from "react";
import type { Metadata } from "next";
import { MyActivity } from "@/components/community/MyActivity";

export const metadata: Metadata = { title: "내 커뮤니티 활동" };

/** 로그인 필요 ((service) 그룹) — 전체 마이페이지가 아니라 "내 활동" 컴포넌트만 연결 */
export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[40vh]" aria-busy="true" />}>
      <MyActivity />
    </Suspense>
  );
}
