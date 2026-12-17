import { WelcomeOnboarding } from "@/components/auth/WelcomeOnboarding";

export const metadata = { title: "관심 재능 설정" };

/** 신규 회원 온보딩 (/welcome) — /onboarding 은 서비스 소개 페이지이므로 별도 경로 사용 */
export default function WelcomePage() {
  return <WelcomeOnboarding />;
}
