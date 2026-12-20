/**
 * 마이페이지 API — NestJS DashboardController · CalendarController 와 연동 (STEP 10)
 *
 *   GET    /api/members/me/dashboard                 대시보드 (코인·활동 요약·다가오는 일정·진행 중 거래·최근 활동)
 *   GET    /api/members/me/activity-summary?period=  성장 기록 7d|30d|90d
 *   GET    /api/calendar/me?startAt&endAt            통합 일정 (KST 날짜, 최대 62일)
 *   POST   /api/calendar/me/personal-events          개인 일정 추가
 *   PATCH  /api/calendar/me/personal-events/:id      개인 일정 수정 (전체 값)
 *   DELETE /api/calendar/me/personal-events/:id      개인 일정 삭제
 *
 * 회원은 로그인 쿠키(JWT)로 서버가 판단하므로 회원 ID 를 보내지 않는다.
 */
import type { BookingStatus } from "@/lib/booking/policy";
import { apiFetch, type ApiResponse } from "./client";
import type { StatisticsRange, WalletStatistics } from "./wallet";

export type CalendarSourceType = "BOOKING" | "STUDY_GROUP" | "CHALLENGE" | "PERSONAL";
export type CalendarColorType = "TALENT" | "STUDY" | "CHALLENGE" | "PERSONAL";

export interface CalendarEvent {
  id: string;
  sourceId: number;
  sourceType: CalendarSourceType;
  title: string;
  description: string | null;
  /** KST ISO (+09:00). 종일 일정은 시작일 00:00 */
  startAt: string;
  /** KST ISO. 종일 일정은 마지막 날 "다음 날" 00:00 (미포함) */
  endAt: string;
  allDay: boolean;
  status: string;
  colorType: CalendarColorType;
  detailUrl: string | null;
  editable: boolean;
  tentative?: boolean;
  role?: "PROVIDER" | "REQUESTER";
  counterpartNickname?: string;
  checkInDates?: string[];
}

export interface DashboardTrade {
  bookingId: number;
  talentTitle: string;
  status: BookingStatus;
  role: "PROVIDER" | "REQUESTER";
  counterpartNickname: string;
  startAt: string;
  endAt: string;
  requiredTimeCoin: number;
  chatRoomId: number | null;
}

export interface DashboardRecent {
  id: string;
  type: "TRADE" | "COIN" | "POST" | "COMMENT" | "CHECK_IN";
  title: string;
  description: string | null;
  amount: number | null;
  url: string | null;
  at: string;
}

export interface Dashboard {
  profile: { id: number; nickname: string; introduction: string | null; avatarUrl: string | null };
  coin: { month: string; totalBalance: number; availableBalance: number; lockedBalance: number; monthEarned: number; monthSpent: number };
  activity: {
    providedMinutes: number;
    usedMinutes: number;
    completedTrades: number;
    talentCount: number;
    studyCount: number;
    challengeCount: number;
  };
  upcoming: CalendarEvent[];
  activeTrades: DashboardTrade[];
  activeTradeCount: number;
  recent: DashboardRecent[];
}

export interface ActivitySummary {
  period: StatisticsRange;
  from: string;
  to: string;
  coin: WalletStatistics;
  providedMinutes: number;
  usedMinutes: number;
  completedTrades: number;
  checkIns: number;
  posts: number;
  comments: number;
}

export interface PersonalEventInput {
  title: string;
  description?: string;
  allDay: boolean;
  /** allDay=false: "2026-12-24T19:00:00+09:00" */
  startAt?: string;
  endAt?: string;
  /** allDay=true: "2026-12-24" (KST, 포함) */
  startDate?: string;
  endDate?: string;
}

export interface PersonalEventSaved {
  event: CalendarEvent;
  /** 시간이 겹치는 다른 일정 — 안내만, 저장은 이미 됨 */
  overlaps: CalendarEvent[];
}

const get = async <T>(path: string) => (await apiFetch<ApiResponse<T>>(path)).data;
const send = async <T>(method: string, path: string, body?: unknown) =>
  (await apiFetch<ApiResponse<T>>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })).data;

export const myApi = {
  dashboard: () => get<Dashboard>("/members/me/dashboard"),
  activitySummary: (period: StatisticsRange) => get<ActivitySummary>(`/members/me/activity-summary?period=${period}`),
};

export const calendarApi = {
  range: (startAt: string, endAt: string) =>
    get<{ startAt: string; endAt: string; events: CalendarEvent[] }>(`/calendar/me?startAt=${startAt}&endAt=${endAt}`),
  create: (input: PersonalEventInput) => send<PersonalEventSaved>("POST", "/calendar/me/personal-events", input),
  update: (id: number, input: PersonalEventInput) => send<PersonalEventSaved>("PATCH", `/calendar/me/personal-events/${id}`, input),
  remove: (id: number) => send<{ id: number }>("DELETE", `/calendar/me/personal-events/${id}`),
};
