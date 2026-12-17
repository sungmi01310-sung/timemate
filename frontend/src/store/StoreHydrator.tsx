"use client";

import { useEffect } from "react";
import { useAuthStore } from "./authStore";
import { useNotificationStore } from "./notificationStore";
import { useLikeStore } from "./likeStore";

/**
 * 앱 시작 시 상태 복원
 * - 인증: 서버(/auth/me)에 쿠키 세션 확인 — localStorage 를 쓰지 않는다
 * - 그 외 persist 스토어: SSR 결과와 맞추기 위해 skipHydration 으로 생성하고 마운트 후 localStorage 값으로 복원
 */
export function StoreHydrator() {
  useEffect(() => {
    // 이전 버전(데모 로그인)이 남긴 사용자 정보 정리
    localStorage.removeItem("tm-auth");
    // STEP 8 이전 [MOCK] 코인 원장 정리 — 지갑은 이제 서버(/wallet/me)에서만 받는다
    localStorage.removeItem("tm-wallet");
    void useAuthStore.getState().restore();
    void useNotificationStore.persist.rehydrate();
    void useLikeStore.persist.rehydrate();
  }, []);
  return null;
}
