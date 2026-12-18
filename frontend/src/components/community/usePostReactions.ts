"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError } from "@/lib/api/client";
import { setBookmark, setPostLike } from "@/lib/api/community";
import type { PostSummary } from "@/lib/community/types";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";

type Patch = Pick<PostSummary, "liked" | "likeCount" | "bookmarked">;

/**
 * 좋아요·북마크 — Optimistic Update
 *  1) 화면을 먼저 바꾼다  2) 서버에 요청  3) 성공: 서버가 준 likeCount 로 맞춤 / 실패: 이전 상태로 되돌림
 * 같은 글에 요청이 진행 중이면 추가 클릭은 무시한다. (서버도 PUT/DELETE 멱등이라 수가 어긋나지 않음)
 */
export function usePostReactions(onPatch: (id: number, patch: Partial<Patch>) => void) {
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  const router = useRouter();
  const inflight = useRef(new Set<string>());
  const [busy, setBusy] = useState<Set<number>>(new Set());

  const guard = useCallback(() => {
    if (loggedIn) return true;
    toast.info("로그인 후 이용할 수 있어요.");
    router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    return false;
  }, [loggedIn, router]);

  const run = useCallback(
    async (key: string, id: number, optimistic: Partial<Patch>, rollback: Partial<Patch>, call: () => Promise<Partial<Patch>>) => {
      if (inflight.current.has(key)) return;
      inflight.current.add(key);
      setBusy((s) => new Set(s).add(id));
      onPatch(id, optimistic);
      try {
        onPatch(id, await call());
      } catch (e) {
        onPatch(id, rollback);
        toast.error(e instanceof ApiError && e.status !== 0 ? e.message : "요청을 처리하지 못했어요. 다시 시도해 주세요.");
      } finally {
        inflight.current.delete(key);
        setBusy((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
      }
    },
    [onPatch],
  );

  const toggleLike = useCallback(
    (p: Pick<PostSummary, "id" | "liked" | "likeCount">) => {
      if (!guard()) return;
      const next = !p.liked;
      void run(
        `like:${p.id}`,
        p.id,
        { liked: next, likeCount: Math.max(0, p.likeCount + (next ? 1 : -1)) },
        { liked: p.liked, likeCount: p.likeCount },
        async () => {
          const r = await setPostLike(p.id, next);
          return { liked: r.liked, likeCount: r.likeCount };
        },
      );
    },
    [guard, run],
  );

  const toggleBookmark = useCallback(
    (p: Pick<PostSummary, "id" | "bookmarked">) => {
      if (!guard()) return;
      const next = !p.bookmarked;
      void run(`bookmark:${p.id}`, p.id, { bookmarked: next }, { bookmarked: p.bookmarked }, async () => {
        const r = await setBookmark(p.id, next);
        toast.show(r.bookmarked ? "북마크에 저장했어요." : "북마크를 해제했어요.");
        return { bookmarked: r.bookmarked };
      });
    },
    [guard, run],
  );

  return { toggleLike, toggleBookmark, busy };
}
