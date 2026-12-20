/** 성장 챌린지 타입·API — backend/src/domain/response/challenge.response.ts */
import type { CategoryId } from "@/types";
import { apiFetch, type ApiResponse } from "@/lib/api/client";
import type { Page, PostAuthor } from "./types";

export type ChallengePhase = "UPCOMING" | "ONGOING" | "ENDED";
export const PHASE_LABEL: Record<ChallengePhase, string> = { UPCOMING: "시작 전", ONGOING: "진행 중", ENDED: "종료" };

export interface ChallengeSummary {
  id: number;
  title: string;
  category: CategoryId;
  imageUrl: string | null;
  goal: string;
  startDate: string;
  endDate: string;
  targetCount: number;
  phase: ChallengePhase;
  participantCount: number;
  isSample: boolean;
  creator: PostAuthor;
}

/** 진행률은 서버가 계산한 값만 표시한다 */
export interface ChallengeProgress {
  checkInCount: number;
  targetCount: number;
  percent: number;
  checkedInToday: boolean;
  canCheckIn: boolean;
  dates: string[];
}

export interface ChallengeDetail extends ChallengeSummary {
  description: string;
  certMethod: string;
  today: string;
  joined: boolean;
  isCreator: boolean;
  progress: ChallengeProgress | null;
}

export interface CheckIn {
  id: number;
  date: string;
  content: string;
  imageUrl: string | null;
  author: PostAuthor;
  createdAt: string;
}

export interface ChallengeInput {
  title: string;
  category: CategoryId;
  description: string;
  goal: string;
  certMethod: string;
  startDate: string;
  endDate: string;
  targetCount: number;
  imageId?: number;
}

const get = async <T>(path: string) => (await apiFetch<ApiResponse<T>>(path)).data;
const send = async <T>(method: string, path: string, body?: unknown) =>
  (await apiFetch<ApiResponse<T>>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })).data;

export function getChallenges(q: { status?: "active" | "upcoming" | "ongoing" | "ended" | "all"; category?: CategoryId | null; sort?: "latest" | "popular"; page?: number; pageSize?: number }) {
  const sp = new URLSearchParams();
  if (q.status) sp.set("status", q.status);
  if (q.category) sp.set("category", q.category);
  if (q.sort) sp.set("sort", q.sort);
  sp.set("page", String(q.page ?? 1));
  sp.set("pageSize", String(q.pageSize ?? 9));
  return get<Page<ChallengeSummary>>(`/community/challenges?${sp}`);
}
export const getChallenge = (id: number) => get<ChallengeDetail>(`/community/challenges/${id}`);
export const getCheckIns = (id: number, page = 1) => get<Page<CheckIn>>(`/community/challenges/${id}/check-ins?page=${page}`);
export const createChallenge = (input: ChallengeInput) => send<ChallengeDetail>("POST", "/community/challenges", input);
export const joinChallenge = (id: number) => send<ChallengeDetail>("POST", `/community/challenges/${id}/join`);
export const withdrawChallenge = (id: number) => send<ChallengeDetail>("DELETE", `/community/challenges/${id}/join`);
export const checkInChallenge = (id: number, content: string, imageId?: number) =>
  send<{ checkIn: CheckIn; progress: ChallengeProgress }>("POST", `/community/challenges/${id}/check-ins`, imageId ? { content, imageId } : { content });
export const getMyChallenges = (page = 1, pageSize = 10, state?: "ONGOING" | "ENDED") =>
  get<Page<ChallengeSummary & { checkInCount: number; percent: number }>>(`/community/me/challenges?page=${page}&pageSize=${pageSize}${state ? `&state=${state}` : ""}`);
