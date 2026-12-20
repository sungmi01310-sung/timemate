/** 스터디·모임 타입·API — backend/src/domain/response/group.response.ts */
import type { CategoryId } from "@/types";
import { apiFetch, type ApiResponse } from "@/lib/api/client";
import type { Page, PostAuthor } from "./types";

export type MeetingType = "ONLINE" | "OFFLINE" | "BOTH";
export type GroupStatus = "RECRUITING" | "CLOSED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type JoinPolicy = "INSTANT" | "APPROVAL";
export type MyGroupStatus = "NONE" | "OWNER" | "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";

export const GROUP_STATUS_LABEL: Record<GroupStatus, string> = {
  RECRUITING: "모집 중",
  CLOSED: "모집 마감",
  IN_PROGRESS: "진행 중",
  COMPLETED: "종료",
  CANCELLED: "취소",
};
export const MEETING_LABEL: Record<MeetingType, string> = { ONLINE: "온라인", OFFLINE: "오프라인", BOTH: "온·오프라인" };
export const JOIN_POLICY_LABEL: Record<JoinPolicy, string> = { INSTANT: "바로 참여", APPROVAL: "모임장 승인 후 참여" };

export interface GroupSummary {
  id: number;
  title: string;
  category: CategoryId;
  imageUrl: string | null;
  summary: string;
  maxMembers: number;
  memberCount: number;
  meetingType: MeetingType;
  location: string | null;
  startDate: string;
  endDate: string;
  recruitUntil: string;
  schedule: string;
  joinPolicy: JoinPolicy;
  status: GroupStatus;
  recruiting: boolean;
  owner: PostAuthor;
  createdAt: string;
}

export interface GroupDetail extends GroupSummary {
  description: string;
  goal: string;
  target: string | null;
  members: (PostAuthor & { role: "OWNER" | "MEMBER" })[];
  myStatus: MyGroupStatus;
  isOwner: boolean;
  applicants: (PostAuthor & { message: string | null; appliedAt: string })[];
}

export interface GroupInput {
  title: string;
  category: CategoryId;
  summary: string;
  description: string;
  goal: string;
  target: string | null;
  maxMembers: number;
  meetingType: MeetingType;
  location: string | null;
  startDate: string;
  endDate: string;
  recruitUntil: string;
  schedule: string;
  joinPolicy: JoinPolicy;
  imageId?: number;
}

export interface GroupQuery {
  q?: string;
  category?: CategoryId | null;
  status?: "recruiting" | "all";
  page?: number;
  pageSize?: number;
}

const get = async <T>(path: string) => (await apiFetch<ApiResponse<T>>(path)).data;
const send = async <T>(method: string, path: string, body?: unknown) =>
  apiFetch<ApiResponse<T>>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export function getGroups(q: GroupQuery) {
  const sp = new URLSearchParams();
  if (q.q) sp.set("q", q.q);
  if (q.category) sp.set("category", q.category);
  if (q.status) sp.set("status", q.status);
  sp.set("page", String(q.page ?? 1));
  sp.set("pageSize", String(q.pageSize ?? 9));
  return get<Page<GroupSummary>>(`/community/groups?${sp}`);
}
export const getGroup = (id: number) => get<GroupDetail>(`/community/groups/${id}`);
export const createGroup = async (input: GroupInput) => (await send<GroupDetail>("POST", "/community/groups", input)).data;
export const joinGroup = (id: number, message?: string) => send<{ status: MyGroupStatus }>("POST", `/community/groups/${id}/join`, message ? { message } : {});
export const leaveGroup = (id: number) => send<{ status: MyGroupStatus }>("DELETE", `/community/groups/${id}/join`);
export const approveMember = (id: number, memberId: number) => send("POST", `/community/groups/${id}/members/${memberId}/approve`);
export const rejectMember = (id: number, memberId: number) => send("POST", `/community/groups/${id}/members/${memberId}/reject`);
export const closeGroup = (id: number) => send("POST", `/community/groups/${id}/close`);
export const completeGroup = (id: number) => send("POST", `/community/groups/${id}/complete`);
export const getMyGroups = (page = 1, pageSize = 10, role?: "OWNER" | "MEMBER") =>
  get<Page<GroupSummary & { myStatus: MyGroupStatus }>>(`/community/me/groups?page=${page}&pageSize=${pageSize}${role ? `&role=${role}` : ""}`);
