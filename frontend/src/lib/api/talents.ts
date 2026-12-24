/**
 * 재능(Talent) API — NestJS TalentController 와 연동 (STEP 6)
 *
 *   GET    /api/talents                 검색·목록
 *   GET    /api/talents/regions         오프라인 지역 목록
 *   GET    /api/talents/:id             상세 (비활성은 제공자 본인만)
 *   GET    /api/talents/:id/availability 날짜별 예약 가능 시간
 *   POST   /api/talents                 등록           PATCH  /api/talents/:id   수정
 *   DELETE /api/talents/:id             비활성화       PUT/DELETE /api/talents/:id/image  대표 이미지
 *   GET    /api/members/me/talents      내 재능
 *
 * - 재능 데이터는 mock 을 쓰지 않는다. (실제 등록된 재능만 표시)
 * - 서버 응답(숫자 id, durationMinutes, MeetingType)을 화면 타입(문자열 id, hours, mode)으로 변환한다.
 * - 평점·후기·관심 수는 아직 API 가 없으므로 0 으로 두고, 화면은 "후기 없음"으로 표시한다. (후기 API 는 이후 단계)
 * - [MOCK] 인기 검색 키워드, 관심(하트) 초기값만 mock 이다.
 */
import type { CategoryId, Talent, TalentDetail, TradeMode, User } from "@/types";
import { toQueryString, type TalentQuery } from "@/lib/talentQuery";
import { apiFetch, type ApiResponse } from "./client";
import { uploadFile, type UploadOptions } from "./upload";

/* ── 서버 응답 타입 (backend/src/domain/response/talent.response.ts) ── */

export type MeetingType = "ONLINE" | "OFFLINE" | "BOTH";
export type TalentStatus = "ACTIVE" | "INACTIVE";

interface ApiProvider {
  id: number;
  nickname: string;
  profileImageUrl: string | null;
  introduction: string | null;
}

interface ApiTalentSummary {
  id: number;
  title: string;
  category: CategoryId;
  summary: string;
  imageUrl: string | null;
  durationMinutes: number;
  requiredTimeCoin: number;
  meetingType: MeetingType;
  location: string | null;
  status: TalentStatus;
  bookingCount: number;
  provider: ApiProvider;
  createdAt: string;
  updatedAt: string;
}

interface ApiTalentDetail extends ApiTalentSummary {
  description: string;
  offerings: string[];
  targets: string[];
  materials: string[];
  process: string[];
  notes: string[];
  availability: { dayOfWeek: number; start: string; end: string }[];
  blockedDates: string[];
  isOwner: boolean;
}

interface ApiPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/* ── 화면 타입 ─────────────────────────────────────────────── */

export type TalentProvider = Pick<User, "id" | "nickname" | "avatarUrl" | "bio">;

/** 목록·카드용: 재능 + 제공자 요약 */
export type TalentWithProvider = Talent & {
  provider: TalentProvider;
  requiredTimeCoin: number;
  bookingCount: number;
  status: TalentStatus;
};

/** 상세용 */
export type TalentDetailResponse = TalentDetail &
  TalentWithProvider & {
    isOwner: boolean;
    blockedDates: string[];
    durationMinutes: number;
    meetingType: MeetingType;
  };

export interface TalentSearchResult {
  items: TalentWithProvider[];
  total: number;
  page: number;
  totalPages: number;
}

/** 등록·수정 요청 본문 (backend CreateTalentDTO) */
export interface TalentInput {
  title: string;
  category: CategoryId;
  summary: string;
  description: string;
  offerings: string[];
  targets: string[];
  materials: string[];
  process: string[];
  notes: string[];
  durationMinutes: number;
  meetingType: MeetingType;
  location?: string;
  availability: { dayOfWeek: number; start: string; end: string }[];
  blockedDates: string[];
}

export interface TimeSlot {
  startAt: string;
  endAt: string;
  time: string;
  available: boolean;
}

export interface AvailabilityDay {
  date: string;
  dayOfWeek: number;
  blocked: boolean;
  slots: TimeSlot[];
}

export interface TalentAvailability {
  talentId: number;
  durationMinutes: number;
  timezone: string;
  from: string;
  to: string;
  bookableUntil: string;
  days: AvailabilityDay[];
}

/* ── 변환 ──────────────────────────────────────────────────── */

const MODE: Record<MeetingType, TradeMode> = { ONLINE: "online", OFFLINE: "offline", BOTH: "both" };

export const toProvider = (p: ApiProvider): TalentProvider => ({
  id: String(p.id),
  nickname: p.nickname,
  avatarUrl: p.profileImageUrl ?? undefined,
  bio: p.introduction ?? "",
});

function toTalent(t: ApiTalentSummary): TalentWithProvider {
  return {
    id: String(t.id),
    providerId: String(t.provider.id),
    title: t.title,
    summary: t.summary,
    description: "",
    category: t.category,
    imageUrl: t.imageUrl ?? undefined,
    hours: t.durationMinutes / 60,
    requiredTimeCoin: t.requiredTimeCoin,
    mode: MODE[t.meetingType],
    region: t.location ?? undefined,
    availableTimes: [],
    rating: 0,
    reviewCount: 0,
    likeCount: 0,
    isPublic: t.status === "ACTIVE",
    createdAt: t.createdAt,
    provider: toProvider(t.provider),
    bookingCount: t.bookingCount,
    status: t.status,
  };
}

function toDetail(t: ApiTalentDetail): TalentDetailResponse {
  return {
    ...toTalent(t),
    description: t.description,
    images: t.imageUrl ? [t.imageUrl] : [],
    offerings: t.offerings,
    targets: t.targets,
    materials: t.materials,
    process: t.process,
    notes: t.notes,
    schedule: t.availability.map((a) => ({ day: a.dayOfWeek as 0 | 1 | 2 | 3 | 4 | 5 | 6, start: a.start, end: a.end })),
    isOwner: t.isOwner,
    blockedDates: t.blockedDates,
    durationMinutes: t.durationMinutes,
    meetingType: t.meetingType,
  };
}

const get = async <T>(path: string) => (await apiFetch<ApiResponse<T>>(path)).data;
const send = async <T>(method: string, path: string, body?: unknown) =>
  (await apiFetch<ApiResponse<T>>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })).data;

const toPage = (p: ApiPage<ApiTalentSummary>): TalentSearchResult => ({
  items: p.items.map(toTalent),
  total: p.total,
  page: p.page,
  totalPages: p.totalPages,
});

/* ── 목록 / 검색 ───────────────────────────────────────────── */

/**
 * 재능 검색. "내 코인 이내"는 서버 지갑에서 받은 사용 가능 코인을 maxCoin 으로 보낸다 (검색 조건일 뿐, 잔액 검증은 확정 때 서버가 다시 함).
 * 서버가 지원하지 않는 최소 평점은 보내지 않는다.
 * (평점 데이터가 없어 rating 정렬은 서버에서 최신순으로 대체)
 */
export async function searchTalents(query: TalentQuery, ctx: { pageSize?: number; maxCoin?: number } = {}): Promise<TalentSearchResult> {
  const sp = new URLSearchParams(toQueryString({ ...query, affordable: false, minRating: null }));
  sp.set("pageSize", String(ctx.pageSize ?? 9));
  if (query.affordable && ctx.maxCoin !== undefined) sp.set("maxCoin", String(ctx.maxCoin));
  return toPage(await get<ApiPage<ApiTalentSummary>>(`/talents?${sp}`));
}

export async function getTalentRegions() {
  return (await get<{ regions: string[] }>(`/talents/regions`)).regions;
}

/** 추천 재능 (메인) — 신청 많은 순 → 최신순, 내 재능 제외 */
export async function getRecommendedTalents(params: { excludeUserId?: string; limit?: number }) {
  const { excludeUserId, limit = 4 } = params;
  const page = await get<ApiPage<ApiTalentSummary>>(`/talents?sort=recommended&pageSize=${limit + 4}`);
  return page.items
    .map(toTalent)
    .filter((t) => t.providerId !== excludeUserId)
    .slice(0, limit);
}

/** 인기 재능 (메인) */
export async function getPopularTalents(params: { category?: CategoryId; limit?: number } = {}) {
  const { category, limit = 4 } = params;
  const q = new URLSearchParams({ sort: "popular", pageSize: String(limit), ...(category ? { category } : {}) });
  return toPage(await get<ApiPage<ApiTalentSummary>>(`/talents?${q}`)).items;
}

/** 여러 id 의 재능 (관심 재능) — 숫자 id 만 서버에 요청 */
export async function getTalentsByIds(ids: string[]) {
  const valid = ids.filter((id) => /^\d+$/.test(id)).slice(0, 24);
  if (!valid.length) return [];
  return toPage(await get<ApiPage<ApiTalentSummary>>(`/talents?ids=${valid.join(",")}&pageSize=24`)).items;
}

/** 제공자의 다른 재능 */
export async function getProviderTalents(providerId: string, excludeId?: string) {
  const page = await get<ApiPage<ApiTalentSummary>>(`/talents?provider=${encodeURIComponent(providerId)}&sort=latest&pageSize=7`);
  return page.items
    .map(toTalent)
    .filter((t) => t.id !== excludeId)
    .slice(0, 6);
}

/* ── 상세 ──────────────────────────────────────────────────── */

/** 재능 상세. 없거나 비공개면 null */
export async function getTalentDetail(id: string): Promise<TalentDetailResponse | null> {
  if (!/^\d+$/.test(id)) return null;
  try {
    return toDetail(await get<ApiTalentDetail>(`/talents/${id}`));
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

export function getTalentAvailability(id: string, range: { from?: string; to?: string } = {}) {
  const sp = new URLSearchParams();
  if (range.from) sp.set("from", range.from);
  if (range.to) sp.set("to", range.to);
  return get<TalentAvailability>(`/talents/${id}/availability${sp.size ? `?${sp}` : ""}`);
}

/* ── 등록 · 수정 (로그인 필요) ─────────────────────────────── */

export const createTalent = async (input: TalentInput) => toDetail(await send<ApiTalentDetail>("POST", "/talents", input));

export const updateTalent = async (id: string, input: Partial<TalentInput>) =>
  toDetail(await send<ApiTalentDetail>("PATCH", `/talents/${id}`, input));

export const deactivateTalent = (id: string) => send<undefined>("DELETE", `/talents/${id}`);

/** 공개(ACTIVE)·비공개(INACTIVE) 전환 — 진행 중인 거래는 그대로 유지된다 (STEP 10) */
export const setTalentStatus = async (id: string, status: "ACTIVE" | "INACTIVE") =>
  toDetail(await send<ApiTalentDetail>("PATCH", `/talents/${id}/status`, { status }));

/* ── 저장한 재능 (관심 재능, STEP 10) — 서버 tbl_talent_bookmark ── */

export const getBookmarkedTalentIds = async () => (await get<{ ids: number[] }>("/talents/bookmarks/ids")).ids.map(String);
export const bookmarkTalent = (id: string) => send<{ talentId: number; bookmarked: boolean }>("PUT", `/talents/${id}/bookmark`);
export const unbookmarkTalent = (id: string) => send<{ talentId: number; bookmarked: boolean }>("DELETE", `/talents/${id}/bookmark`);
export type SavedTalent = TalentWithProvider & { savedAt: string };
export async function getSavedTalents(page = 1, pageSize = 12) {
  const p = await get<ApiPage<ApiTalentSummary & { savedAt: string }>>(`/talents/bookmarks?page=${page}&pageSize=${pageSize}`);
  return { items: p.items.map((t): SavedTalent => ({ ...toTalent(t), savedAt: t.savedAt })), total: p.total, page: p.page, totalPages: Math.max(1, p.totalPages) };
}

/** 대표 이미지 업로드 — multipart/form-data, 필드명 image */
/** 대표 이미지 — 저장소에 직접 올린 뒤(uploadFile) fileId 만 연결한다 */
export async function uploadTalentImage(id: string, file: File, opts?: UploadOptions) {
  const uploaded = await uploadFile("TALENT", file, opts);
  return toDetail(
    (await apiFetch<ApiResponse<ApiTalentDetail>>(`/talents/${id}/image`, { method: "PUT", body: JSON.stringify({ fileId: uploaded.id }) })).data,
  );
}

export const removeTalentImage = async (id: string) => toDetail(await send<ApiTalentDetail>("DELETE", `/talents/${id}/image`));

export const getMyTalents = async () => (await get<ApiTalentSummary[]>(`/members/me/talents`)).map(toTalent);

/* ── 추천 검색어 (정적 문구) ────────────────────────────────────── */

/**
 * 운영자가 고른 고정 목록 — 서버 데이터가 아니다.
 * 실제 검색 순위가 아니므로 화면에는 "추천 검색어"로 표시한다. 검색 로그 API 가 생기면 인기 검색어로 교체.
 */
const SUGGESTED_KEYWORDS = ["React", "영상 편집", "영어 회화", "피그마", "요가", "파이썬"];

export async function getPopularKeywords() {
  return [...SUGGESTED_KEYWORDS];
}


