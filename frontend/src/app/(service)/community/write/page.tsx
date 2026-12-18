import type { Metadata } from "next";
import { WritePostPage } from "@/components/community/WritePostPage";

export const metadata: Metadata = { title: "글쓰기" };

/** 로그인 필요 ((service) 그룹) — 실제 권한은 서버 JwtAuthGuard 가 확인 */
export default function Page() {
  return <WritePostPage />;
}
