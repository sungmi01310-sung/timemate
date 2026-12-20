import type { Metadata } from "next";
import { Dashboard } from "@/components/my/Dashboard";

export const metadata: Metadata = { title: "대시보드" };

/** /my — 개인 대시보드 (로그인 필요: (service) 그룹, 데이터는 서버가 JWT 의 회원 기준으로만 조회) */
export default function Page() {
  return <Dashboard />;
}
