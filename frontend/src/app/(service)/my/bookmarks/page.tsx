import { Suspense } from "react";
import type { Metadata } from "next";
import { SavedContent } from "@/components/my/SavedContent";

export const metadata: Metadata = { title: "저장한 콘텐츠" };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[40vh]" aria-busy="true" />}>
      <SavedContent />
    </Suspense>
  );
}
