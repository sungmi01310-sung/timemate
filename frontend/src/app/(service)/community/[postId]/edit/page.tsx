import { Suspense } from "react";
import type { Metadata } from "next";
import { EditPostPage } from "@/components/community/WritePostPage";

export const metadata: Metadata = { title: "게시글 수정" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <EditPostPage />
    </Suspense>
  );
}
