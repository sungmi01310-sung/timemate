import type { Metadata } from "next";
import { ChallengeForm } from "@/components/community/ChallengeForm";

export const metadata: Metadata = { title: "챌린지 만들기" };

/** 로그인 필요 ((service) 그룹) */
export default function Page() {
  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
      <div className="page-container max-w-3xl pt-8 md:pt-12">
        <p className="text-caption font-bold tracking-[0.16em] text-point uppercase">New Challenge</p>
        <h1 className="mt-2 text-[clamp(1.75rem,3.6vw,2.5rem)] leading-tight font-bold tracking-tight">챌린지 만들기</h1>
        <p className="mt-2 mb-8 text-fg-muted md:mb-10">하루 한 번 인증하는 작은 실천을 메이트와 함께해 보세요.</p>
        <ChallengeForm />
      </div>
    </div>
  );
}
