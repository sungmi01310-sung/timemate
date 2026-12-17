import { Suspense } from "react";
import type { Metadata } from "next";
import { EditTalentPage } from "@/components/talents/form/EditTalentPage";

export const metadata: Metadata = { title: "재능 수정" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <EditTalentPage />
    </Suspense>
  );
}
