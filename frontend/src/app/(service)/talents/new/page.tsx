import type { Metadata } from "next";
import { TalentForm } from "@/components/talents/form/TalentForm";

export const metadata: Metadata = { title: "재능 등록" };

/** 재능 등록 (로그인 필요 — (service) 레이아웃의 AppShell 이 확인) */
export default function Page() {
  return (
    <div className="page-container">
      <TalentForm />
    </div>
  );
}
