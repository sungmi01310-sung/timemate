import { Suspense } from "react";
import { ChatShell } from "@/components/chat/ChatShell";

/** 채팅 목록은 방을 옮겨 다녀도 유지된다 (레이아웃에 둠) */
export default function ChatLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <ChatShell>{children}</ChatShell>
    </Suspense>
  );
}
