"use client";

import { useAuthStore } from "@/store/authStore";

/** 글쓰기 이동 주소 — 비회원은 로그인 후 글쓰기로 돌아오도록 */
export function useWriteHref() {
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  return loggedIn ? "/community/write" : `/login?next=${encodeURIComponent("/community/write")}`;
}
