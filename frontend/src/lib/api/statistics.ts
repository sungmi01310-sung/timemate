/**
 * 통계 API — NestJS StatisticsController 와 연동 (STEP 11)
 *
 *   GET /api/statistics/me/summary|trades|wallet|categories|community?period=&from=&to=
 *   GET /api/statistics/me/activity        최근 53주 히트맵
 *   GET /api/statistics/public/summary     메인 페이지 공개 통계 (로그인 불필요)
 *
 * 서버가 묶음(일·주·월)별로 집계한 숫자만 받는다. 화면에서 원본 데이터를 모아 계산하지 않는다.
 */
import { apiFetch, type ApiResponse } from "./client";

export type StatPeriod = "7d" | "30d" | "90d" | "year" | "all" | "custom";
export type StatBucket = "day" | "week" | "month";
export interface StatQuery {
  period: StatPeriod;
  from?: string;
  to?: string;
}
interface Range {
  period: StatPeriod;
  from: string;
  to: string;
  bucket: StatBucket;
}
export interface BucketPoint {
  key: string;
  start: string;
  end: string;
}
export interface Badge {
  code: string;
  label: string;
  description: string;
  earned: boolean;
  current: number;
  target: number;
  unit: string;
}
export interface StatSummary extends Range {
  providedMinutes: number;
  usedMinutes: number;
  completedTrades: number;
  earnedCoins: number;
  spentCoins: number;
  checkIns: number;
  posts: number;
  comments: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  badges: Badge[];
}
export interface StatTrades extends Range {
  providedMinutes: number;
  usedMinutes: number;
  completedTrades: number;
  points: (BucketPoint & { providedMinutes: number; usedMinutes: number; providedCount: number; usedCount: number })[];
}
export interface StatWallet extends Range {
  earned: number;
  spent: number;
  net: number;
  availableBalance: number;
  lockedBalance: number;
  points: (BucketPoint & { earned: number; spent: number })[];
}
export interface StatCategories extends Range {
  totalMinutes: number;
  items: { category: string; providedMinutes: number; usedMinutes: number; trades: number }[];
}
export interface StatCommunity extends Range {
  posts: number;
  comments: number;
  likesReceived: number;
  groupsJoined: number;
  groupsCreated: number;
  challengesJoined: number;
  checkIns: number;
  challengeGoals: number;
  points: (BucketPoint & { posts: number; comments: number; checkIns: number })[];
}
export interface StatActivity {
  from: string;
  to: string;
  thresholds: number[];
  activeDays: number;
  totalActivities: number;
  currentStreak: number;
  longestStreak: number;
  days: { date: string; count: number; level: number }[];
}
export interface PublicSummary {
  members: number;
  exchangedMinutes: number;
  completedTrades: number;
  activeTalents: number;
  updatedAt: string;
}

const qs = (q: StatQuery) => {
  const s = new URLSearchParams({ period: q.period });
  if (q.period === "custom" && q.from && q.to) {
    s.set("from", q.from);
    s.set("to", q.to);
  }
  return s.toString();
};
const get = <T,>(path: string) => apiFetch<ApiResponse<T>>(path).then((r) => r.data);

export const statisticsApi = {
  summary: (q: StatQuery) => get<StatSummary>(`/statistics/me/summary?${qs(q)}`),
  trades: (q: StatQuery) => get<StatTrades>(`/statistics/me/trades?${qs(q)}`),
  wallet: (q: StatQuery) => get<StatWallet>(`/statistics/me/wallet?${qs(q)}`),
  categories: (q: StatQuery) => get<StatCategories>(`/statistics/me/categories?${qs(q)}`),
  community: (q: StatQuery) => get<StatCommunity>(`/statistics/me/community?${qs(q)}`),
  activity: () => get<StatActivity>("/statistics/me/activity"),
  publicSummary: () => get<PublicSummary>("/statistics/public/summary"),
};

/** 분 → "3시간 20분" */
export function formatMinutes(min: number) {
  if (min < 60) return `${min}분`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

/** 묶음 축 라벨 */
export function bucketLabel(p: BucketPoint, bucket: StatBucket, multiYear = false) {
  const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
  if (bucket === "day") return md(p.start);
  if (bucket === "week") return `${md(p.start)}~`;
  return multiYear ? `${p.key.slice(2, 4)}.${Number(p.key.slice(5, 7))}` : `${Number(p.key.slice(5, 7))}월`;
}

/** 묶음 기간 전체 이름 (툴팁·표) */
export function bucketTitle(p: BucketPoint, bucket: StatBucket) {
  const full = (k: string) => `${k.slice(0, 4)}.${Number(k.slice(5, 7))}.${Number(k.slice(8, 10))}`;
  if (bucket === "day") return full(p.start);
  if (bucket === "month") return `${p.key.slice(0, 4)}년 ${Number(p.key.slice(5, 7))}월`;
  return `${full(p.start)} ~ ${full(p.end)}`;
}
