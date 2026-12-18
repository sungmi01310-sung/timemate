/**
 * 커뮤니티 피드 검색 조건 ↔ URL Query
 *   /community?category=TALENT&q=포토샵&tag=design&period=week&sort=popular&page=2
 * URL 이 조건의 원본 → 새로고침·뒤로 가기·링크 공유 시 같은 결과.
 * 이름은 NestJS GET /api/community/posts 의 쿼리와 같다.
 */
import { POST_CATEGORIES, type PostCategory } from "./types";

export const FEED_SORTS = [
  { value: "latest", label: "최신순" },
  { value: "popular", label: "인기순" },
  { value: "comments", label: "댓글순" },
] as const;
export type FeedSort = (typeof FEED_SORTS)[number]["value"];

export const FEED_PERIODS = [
  { value: "all", label: "전체 기간" },
  { value: "day", label: "최근 24시간" },
  { value: "week", label: "최근 1주" },
  { value: "month", label: "최근 1개월" },
  { value: "year", label: "최근 1년" },
] as const;
export type FeedPeriod = (typeof FEED_PERIODS)[number]["value"];

export interface FeedQuery {
  q: string;
  category: PostCategory | null;
  tag: string | null;
  period: FeedPeriod;
  sort: FeedSort;
  page: number;
}

const oneOf = <T extends string>(v: string | null, list: readonly { value: T }[], fallback: T): T =>
  list.some((x) => x.value === v) ? (v as T) : fallback;

export function parseFeedQuery(sp: URLSearchParams): FeedQuery {
  const category = sp.get("category");
  const page = Number(sp.get("page"));
  return {
    q: (sp.get("q") ?? "").slice(0, 50),
    category: POST_CATEGORIES.some((c) => c.id === category) ? (category as PostCategory) : null,
    tag: sp.get("tag")?.slice(0, 20) || null,
    period: oneOf(sp.get("period"), FEED_PERIODS, "all"),
    sort: oneOf(sp.get("sort"), FEED_SORTS, "latest"),
    page: Number.isInteger(page) && page > 1 && page <= 1000 ? page : 1,
  };
}

export function toFeedQueryString(q: FeedQuery) {
  const sp = new URLSearchParams();
  if (q.category) sp.set("category", q.category);
  if (q.q) sp.set("q", q.q);
  if (q.tag) sp.set("tag", q.tag);
  if (q.period !== "all") sp.set("period", q.period);
  if (q.sort !== "latest") sp.set("sort", q.sort);
  if (q.page > 1) sp.set("page", String(q.page));
  return sp.toString();
}
