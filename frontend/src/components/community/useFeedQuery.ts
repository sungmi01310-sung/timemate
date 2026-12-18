"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { parseFeedQuery, toFeedQueryString, type FeedQuery } from "@/lib/community/query";

/**
 * URL 쿼리 = 피드 조건. 조건을 바꾸면 URL 을 갱신한다. (재능 찾기 useTalentQuery 와 같은 방식)
 *  update(patch)       → replace (필터·정렬·검색어 입력)
 *  update(patch, true) → push    (카테고리 이동 — 뒤로 가기로 복귀)
 */
export function useFeedQuery() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const query = useMemo(() => parseFeedQuery(new URLSearchParams(sp.toString())), [sp]);

  const update = useCallback(
    (patch: Partial<FeedQuery>, push = false) => {
      const qs = toFeedQueryString({ ...query, page: 1, ...patch });
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (push) router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [query, pathname, router],
  );

  return { query, update, queryString: toFeedQueryString(query) };
}
