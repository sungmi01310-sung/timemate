import type { Metadata } from "next";
import { ChallengeForm } from "@/components/community/ChallengeForm";

export const metadata: Metadata = { title: "챌린지 만들기" };

/** 로그인 필요 ((service) 그룹) */
export default function Page() {
  return (
    <div className="page-container max-w-3xl">
      <h1 className="text-h1">챌린지 만들기</h1>
      <p className="mt-1.5 mb-6 text-fg-muted md:mb-8">하루 한 번 인증하는 작은 실천을 메이트와 함께해 보세요.</p>
      <ChallengeForm />
    </div>
  );
}
