import { SocialSignup } from "@/components/auth/SocialSignup";

export const metadata = { title: "소셜 가입" };

/** 소셜 신규 가입 (STEP 13) — 공급자 인증 뒤 백엔드 콜백이 이 화면으로 보낸다 */
export default function SocialSignupPage() {
  return <SocialSignup />;
}
