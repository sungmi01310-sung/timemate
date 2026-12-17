"use client";

import { useEffect } from "react";
import { create } from "zustand";
import type { ID } from "@/types";
import { walletApi, type ApiWallet } from "@/lib/api/wallet";

/**
 * Time Coin 지갑 상태 — 서버(GET /wallet/me) 응답을 "보관만" 한다.
 *
 * - 화면에서 잔액을 계산하거나 바꾸지 않는다. 거래 처리 후에는 refreshWallet() 으로 서버 값을 다시 받는다.
 * - localStorage 에 저장하지 않는다 (서버가 최종 원본).
 * - 조회 실패 시 잔액을 0 으로 보여주지 않고 ready=false 로 둔다.
 */
interface WalletStore {
  memberId: ID | null;
  wallet: ApiWallet | null;
  loading: boolean;
  error: boolean;
  load: (memberId: ID, force?: boolean) => Promise<void>;
  clear: () => void;
}

let inflight: Promise<void> | null = null;

export const useWalletStore = create<WalletStore>()((set, get) => ({
  memberId: null,
  wallet: null,
  loading: false,
  error: false,
  load: async (memberId, force = false) => {
    const s = get();
    if (!force && s.memberId === memberId && (s.wallet || s.loading)) return;
    if (s.memberId !== memberId) set({ wallet: null });
    set({ memberId, loading: true, error: false });
    const req = walletApi.me().then(
      (wallet) => {
        if (get().memberId === memberId) set({ wallet, loading: false });
      },
      () => {
        if (get().memberId === memberId) set({ loading: false, error: true });
      },
    );
    inflight = req;
    await req;
    if (inflight === req) inflight = null;
  },
  clear: () => set({ memberId: null, wallet: null, loading: false, error: false }),
}));

/** 거래 확정·취소·완료 등 코인이 바뀔 수 있는 처리 후 호출 → 서버 값으로 갱신 */
export function refreshWallet() {
  const { memberId, load } = useWalletStore.getState();
  if (memberId) void load(memberId, true);
}

/**
 * 로그인 회원의 지갑 요약. userId 가 없으면(비로그인) 지갑을 비운다.
 * ready: 서버에서 받은 지갑이 있을 때만 true → 그 전에는 잔액을 표시하지 않는다.
 */
export function useWallet(userId: ID | undefined) {
  const state = useWalletStore();
  const { load, clear } = state;

  useEffect(() => {
    if (userId) void load(userId);
    else clear();
  }, [userId, load, clear]);

  const w = userId && state.memberId === userId ? state.wallet : null;
  return {
    balance: w?.totalBalance ?? 0,
    available: w?.availableBalance ?? 0,
    locked: w?.lockedBalance ?? 0,
    totalEarned: w?.totalEarned ?? 0,
    totalSpent: w?.totalSpent ?? 0,
    ready: w !== null,
    loading: state.loading && w === null,
    error: state.error && w === null,
    refresh: () => userId && load(userId, true),
  };
}
