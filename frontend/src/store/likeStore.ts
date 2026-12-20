"use client";

import { create } from "zustand";
import { bookmarkTalent, getBookmarkedTalentIds, unbookmarkTalent } from "@/lib/api/talents";

/**
 * 관심(저장한) 재능 id 목록 — STEP 10 부터 서버(tbl_talent_bookmark)가 원본.
 * - 로그인하면 StoreHydrator 가 load(), 로그아웃하면 reset()
 * - toggle: 화면에 먼저 반영하고 서버 요청이 실패하면 되돌린 뒤 에러를 던진다 (성공 문구는 성공했을 때만)
 */
interface LikeState {
  ids: string[];
  load: () => Promise<void>;
  reset: () => void;
  toggle: (id: string) => Promise<boolean>; // 토글 후 저장 상태 반환
}

export const useLikeStore = create<LikeState>()((set, get) => ({
  ids: [],
  load: async () => {
    try {
      set({ ids: await getBookmarkedTalentIds() });
    } catch {
      // 하트 표시만 못 할 뿐 — 화면 전체를 막지 않는다
    }
  },
  reset: () => set({ ids: [] }),
  toggle: async (id) => {
    const before = get().ids;
    const liked = !before.includes(id);
    set({ ids: liked ? [...before, id] : before.filter((x) => x !== id) });
    try {
      await (liked ? bookmarkTalent(id) : unbookmarkTalent(id));
      return liked;
    } catch (e) {
      set({ ids: before });
      throw e;
    }
  },
}));
