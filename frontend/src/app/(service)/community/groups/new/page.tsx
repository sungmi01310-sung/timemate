import type { Metadata } from "next";
import { GroupForm } from "@/components/community/GroupForm";

export const metadata: Metadata = { title: "모임 만들기" };

/** 로그인 필요 ((service) 그룹) */
export default function Page() {
  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
      <div className="page-container max-w-3xl pt-8 md:pt-12">
        <p className="text-caption font-bold tracking-[0.16em] text-point uppercase">New Group</p>
        <h1 className="mt-2 text-[clamp(1.75rem,3.6vw,2.5rem)] leading-tight font-bold tracking-tight">모임 만들기</h1>
        <p className="mt-2 mb-8 text-fg-muted md:mb-10">함께 성장할 메이트를 모아 보세요. 모임장도 정원에 포함돼요.</p>
        <GroupForm />
      </div>
    </div>
  );
}
