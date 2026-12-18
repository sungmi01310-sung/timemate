import { Suspense } from "react";
import type { Metadata } from "next";
import { GroupDetailPage } from "@/components/community/GroupDetailPage";

export const metadata: Metadata = { title: "모임" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <GroupDetailPage />
    </Suspense>
  );
}
