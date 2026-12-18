"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/authStore";
import { connectChat, disconnectChat } from "@/store/chatStore";

/**
 * 로그인 상태 ↔ 소켓 연결을 맞춘다 (루트 레이아웃에 한 번만 둔다 → 페이지 이동 시 연결 유지)
 * - 로그인 확인됨 → connect (쿠키 인증)
 * - 비회원·로그아웃·세션 만료 → disconnect + 채팅 상태 비우기
 * Strict Mode 에서 effect 가 두 번 실행돼도 connectChat 은 같은 싱글톤을 재사용한다.
 */
export function ChatConnection() {
  const memberId = useAuthStore((s) => s.member?.id ?? null);
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    if (status === "authenticated" && memberId !== null) connectChat(memberId);
    else if (status === "guest") disconnectChat();
  }, [status, memberId]);

  return null;
}
