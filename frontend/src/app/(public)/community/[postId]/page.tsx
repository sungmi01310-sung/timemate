import { Suspense } from "react";
import type { Metadata } from "next";
import { PostDetailPage } from "@/components/community/PostDetailPage";

export const metadata: Metadata = { title: "게시글" };

/** 비회원도 열람 가능 — 게시글 id 를 useParams 로 읽으므로 Suspense 필요 */
export default function Page() {
  return (
    <Suspense fallback={<div className="page-container min-h-[60vh]" aria-busy="true" />}>
      <PostDetailPage />
    </Suspense>
  );
}
