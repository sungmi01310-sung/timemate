import { AppShell } from "@/components/layout/AppShell";

/** 채팅 영역 — 화면 높이를 꽉 채우는 앱형 레이아웃 (푸터 없음) */
export default function ChatGroupLayout({ children }: { children: React.ReactNode }) {
  return <AppShell fill>{children}</AppShell>;
}
