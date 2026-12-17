"use client";

import { create } from "zustand";
import type { User } from "@/types";
import { authApi, memberToUser, type Member } from "@/lib/api/auth";
import { setSessionExpiredHandler } from "@/lib/api/client";

/**
 * 로그인 상태 / 현재 사용자 (Zustand — 기존 상태 관리 방식 유지)
 *
 * STEP 5 변경점
 * - 데모 사용자 자동 로그인 제거, localStorage 저장 제거 (토큰은 HttpOnly 쿠키에만 존재)
 * - 새로고침 시 restore(): GET /auth/me → 401 이면 refresh 후 재시도 (학원 AuthHydration 패턴)
 * - status: loading(확인 중) / authenticated / guest
 */
export type AuthStatus = "loading" | "authenticated" | "guest";

interface AuthState {
  status: AuthStatus;
  member: Member | null;
  /** 기존 화면 호환용 (Header, Sidebar, CoinSection …) */
  user: User | null;
  isLoggedIn: boolean;
  /** 서버에서 받은 회원 정보로 로그인 상태 설정 */
  setMember: (member: Member) => void;
  /** 로컬 상태만 비우기 (세션 만료 등) */
  clear: () => void;
  /** 앱 시작·새로고침 시 세션 복원 */
  restore: () => Promise<void>;
  /** 서버 로그아웃 + 로컬 상태 비우기 */
  logout: () => Promise<void>;
}

const signedOut = { status: "guest" as const, member: null, user: null, isLoggedIn: false };

export const useAuthStore = create<AuthState>()((set) => ({
  status: "loading",
  member: null,
  user: null,
  isLoggedIn: false,

  setMember: (member) => set({ status: "authenticated", member, user: memberToUser(member), isLoggedIn: true }),
  clear: () => set(signedOut),

  restore: async () => {
    try {
      const { data } = await authApi.me(); // 401 이면 apiFetch 가 refresh 후 1회 재시도
      useAuthStore.getState().setMember(data);
    } catch {
      // 401(세션 없음)·서버 미기동 모두 비회원으로 처리 → 보호 페이지는 로그인으로 이동
      set(signedOut);
    }
  },

  logout: async () => {
    try {
      await authApi.logout();
    } finally {
      set(signedOut);
    }
  },
}));

// refresh 까지 실패 → 로그인 만료: 로컬 상태 정리
setSessionExpiredHandler(() => useAuthStore.getState().clear());

