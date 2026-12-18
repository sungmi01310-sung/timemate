import type { Metadata } from "next";
import { GroupForm } from "@/components/community/GroupForm";

export const metadata: Metadata = { title: "모임 만들기" };

/** 로그인 필요 ((service) 그룹) */
export default function Page() {
  return (
    <div className="page-container max-w-3xl">
      <h1 className="text-h1">모임 만들기</h1>
      <p className="mt-1.5 mb-6 text-fg-muted md:mb-8">함께 성장할 메이트를 모아 보세요. 모임장도 정원에 포함돼요.</p>
      <GroupForm />
    </div>
  );
}
