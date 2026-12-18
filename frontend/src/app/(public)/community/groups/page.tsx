import { Suspense } from "react";
import type { Metadata } from "next";
import { GroupListPage } from "@/components/community/GroupListPage";

export const metadata: Metadata = {
  title: "스터디·모임",
  description: "관심사가 비슷한 메이트를 만나 새로운 배움을 시작해 보세요.",
};

export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <GroupListPage />
    </Suspense>
  );
}
