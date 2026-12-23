"use client";

import { create } from "zustand";
import type { User } from "@/types";
import { authApi, memberToUser, type Member } from "@/lib/api/auth";
import { ApiError, setSessionExpiredHandler } from "@/lib/api/client";

/**
 * 로그인 상태 / 현재 사용자 (Zustand — 기존 상태 관리 방식 유지)
 *
 * STEP 5 변경점
 * - 데모 사용자 자동 로그인 제거, localStorage 저장 제거 (토큰은 HttpOnly 쿠키에만 존재)
 * - 새로고침 시 restore(): GET /auth/me → 401 이면 refresh 후 재시도 (학원 AuthHydration 패턴)
 * - status: loading(확인 중) / authenticated / guest / unavailable
 *   unavailable(STEP 12): 서버에 연결하지 못해 로그인 여부를 알 수 없음 → 로그인 화면으로 보내지 않고 연결 오류를 보여 준다
 */
export type AuthStatus = "loading" | "authenticated" | "guest" | "unavailable";

interface AuthState {
  status: AuthStatus;
  member: Member | null;
  /** 기존 화면 호환용 (Header, Sidebar, CoinSection …) */
  user: User | null;
  isLoggedIn: boolean;
  /** 사용자가 직접 로그아웃·탈퇴해서 비회원이 됨 → 보호 페이지는 로그인 대신 홈으로 보낸다 (STEP 10) */
  signedOutByUser: boolean;
  /** 서버에서 받은 회원 정보로 로그인 상태 설정 */
  setMember: (member: Member) => void;
  /** 로컬 상태만 비우기 — 세션 만료(기본) 또는 탈퇴 완료(byUser=true) */
  clear: (byUser?: boolean) => void;
  /** 앱 시작·새로고침 시 세션 복원 */
  restore: () => Promise<void>;
  /** 서버 로그아웃 + 로컬 상태 비우기 */
  logout: () => Promise<void>;
}

const signedOut = { status: "guest" as const, member: null, user: null, isLoggedIn: false, signedOutByUser: false };
/** 로그아웃 요청이 진행 중인지 (그 사이 도착한 401 을 세션 만료로 처리하지 않기 위함) */
let loggingOut = false;

export const useAuthStore = create<AuthState>()((set) => ({
  status: "loading",
  member: null,
  user: null,
  isLoggedIn: false,
  signedOutByUser: false,

  setMember: (member) => set({ status: "authenticated", member, user: memberToUser(member), isLoggedIn: true, signedOutByUser: false }),
  clear: (byUser = false) => set({ ...signedOut, signedOutByUser: byUser }),

  restore: async () => {
    // 연결 오류 화면의 "다시 시도" → 확인 중 상태로 되돌린다
    if (useAuthStore.getState().status === "unavailable") set({ status: "loading" });
    try {
      const { data } = await authApi.me(); // 401 이면 apiFetch 가 refresh 후 1회 재시도
      useAuthStore.getState().setMember(data);
    } catch (e) {
      // 로그아웃 중이거나 이미 비회원이면 그대로 둔다 (로그아웃 직후 채팅 소켓 재확인 등)
      if (loggingOut || useAuthStore.getState().status === "guest") return;
      // 서버 미기동·네트워크 오류·5xx → 로그인 여부를 알 수 없음 (비회원으로 처리하면 로그인 화면으로 잘못 이동)
      if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) {
        set({ ...signedOut, status: "unavailable" });
        return;
      }
      // 401(세션 없음) → 비회원 → 보호 페이지는 로그인으로 이동
      set(signedOut);
    }
  },

  logout: async () => {
    loggingOut = true;
    try {
      await authApi.logout();
    } finally {
      set({ ...signedOut, signedOutByUser: true });
      loggingOut = false;
    }
  },
}));

// refresh 까지 실패 → 로그인 만료: 로컬 상태 정리 (API 401·채팅 소켓 인증 실패 공통)
// 다음 경우는 무시한다 — signedOutByUser 를 덮어써 로그인 화면으로 잘못 보내지 않도록
//  - 로그아웃 요청 중에 함께 나간 요청(채팅·지갑 등)이 401 을 받은 경우
//  - 이미 로그아웃·탈퇴로 정리된 뒤 늦게 도착한 401(알림 동기화 등)
export function expireSession() {
  const st = useAuthStore.getState();
  if (loggingOut || st.status === "guest") return;
  st.clear();
}
setSessionExpiredHandler(expireSession);
