/**
 * 재능 신청·예약 API — NestJS BookingController 와 연동 (STEP 6)
 *
 *   POST  /api/bookings                신청 (상태 PENDING)
 *   GET   /api/bookings/me             보낸 신청      GET /api/bookings/received  받은 신청
 *   GET   /api/bookings/:id            상세 (+상태 이력)
 *   PATCH /api/bookings/:id/accept     수락 (제공자)  /reject 거절 (제공자)
 *   PATCH /api/bookings/:id/cancel     취소 (시작 전. 확정된 거래면 잠긴 코인 전액 반환)
 *   POST  /api/bookings/:id/confirm    거래 확정 (신청자) — 코인 LOCK            (STEP 8)
 *   POST  /api/bookings/:id/complete   완료 확인 (양쪽) — 양측 확인 시 정산      (STEP 8)
 *   POST  /api/bookings/:id/dispute    문제 신고 (양쪽) — 정산 보류              (STEP 8)
 *
 * STEP 15: 확정·완료 확인·취소는 Idempotency-Key 헤더를 보낸다 (재시도해도 코인은 한 번만 이동).
 *
 * 상태·코인은 서버 응답만 표시한다. 화면에서 임의로 상태를 바꾸지 않고,
 * 버튼 노출도 서버가 계산한 actions 를 따른다. (버튼을 눌러도 서버가 잔액·상태를 다시 검증)
 */
import type { CategoryId } from "@/types";
import type { BookingStatus, DisputeReason } from "@/lib/booking/policy";
import { apiFetch, type ApiResponse } from "./client";
import type { MeetingType, TalentStatus } from "./talents";

export interface BookingMember {
  id: number;
  nickname: string;
  profileImageUrl: string | null;
}

export interface Booking {
  id: number;
  status: BookingStatus;
  role: "REQUESTER" | "PROVIDER";
  talent: { id: number; title: string; category: CategoryId; imageUrl: string | null; status: TalentStatus };
  requester: BookingMember;
  provider: BookingMember;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  requiredTimeCoin: number;
  meetingType: MeetingType;
  location: string | null;
  message: string;
  rejectReason: string | null;
  /* STEP 8 거래 진행 */
  confirmedAt: string | null;
  requesterCompletedAt: string | null;
  providerCompletedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  coinLock: { amount: number; status: "LOCKED" | "RELEASED" | "SETTLED"; lockedAt: string; releasedAt: string | null; settledAt: string | null } | null;
  settlement: { amount: number; settledAt: string } | null;
  dispute: { reason: DisputeReason; description: string; status: "OPEN" | "RESOLVED"; reportedByMe: boolean; createdAt: string } | null;
  actions: {
    canAccept: boolean;
    canReject: boolean;
    canConfirm: boolean;
    canCancel: boolean;
    canComplete: boolean;
    canDispute: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface BookingHistory {
  previousStatus: BookingStatus | null;
  newStatus: BookingStatus;
  changedBy: BookingMember;
  reason: string | null;
  createdAt: string;
}

export interface BookingDetail extends Booking {
  histories: BookingHistory[];
}

export interface BookingPage {
  items: Booking[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateBookingInput {
  talentId: number;
  startAt: string;
  message: string;
  meetingType?: "ONLINE" | "OFFLINE";
}

const call = async <T>(path: string, method = "GET", body?: unknown) =>
  (await apiFetch<ApiResponse<T>>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })).data;

/** 상태 변경 — 서버 안내 문구(예: "2 TC 가 반환되었어요")를 그대로 보여주기 위해 message 도 받는다 */
const act = async (path: string, method: string, body?: unknown, idempotencyKey?: string) => {
  const r = await apiFetch<ApiResponse<BookingDetail>>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
  });
  return { message: r.message, booking: r.data };
};

/**
 * 코인이 움직이는 요청(확정·완료 확인·취소)의 멱등성 키 (STEP 15)
 * 같은 버튼 동작을 다시 보낼 때(응답 유실·타임아웃 후 재시도)는 같은 키를 써야 서버가 한 번만 처리하고 저장된 결과를 돌려준다.
 */
export function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const bookingApi = {
  create: (input: CreateBookingInput) => call<BookingDetail>("/bookings", "POST", input),
  /** box=all: 받은 + 보낸 전체 (STEP 10). statusGroup: ACTIVE(대기·수락·진행·분쟁) / CANCELLED(취소·거절) */
  list: (
    box: "sent" | "received" | "all",
    params: { status?: BookingStatus; statusGroup?: "ACTIVE" | "CANCELLED"; page?: number; pageSize?: number } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.status) sp.set("status", params.status);
    if (params.statusGroup) sp.set("statusGroup", params.statusGroup);
    if (params.page) sp.set("page", String(params.page));
    if (params.pageSize) sp.set("pageSize", String(params.pageSize));
    return call<BookingPage>(`/bookings/${box === "sent" ? "me" : box}${sp.size ? `?${sp}` : ""}`);
  },
  detail: (id: number) => call<BookingDetail>(`/bookings/${id}`),
  accept: (id: number) => act(`/bookings/${id}/accept`, "PATCH"),
  reject: (id: number, reason?: string) => act(`/bookings/${id}/reject`, "PATCH", reason ? { reason } : {}),
  cancel: (id: number, reason?: string, idempotencyKey?: string) => act(`/bookings/${id}/cancel`, "PATCH", reason ? { reason } : {}, idempotencyKey),
  /* STEP 8 거래 — 금액·회원은 서버가 결정하므로 본문을 보내지 않는다 */
  confirm: (id: number, idempotencyKey?: string) => act(`/bookings/${id}/confirm`, "POST", undefined, idempotencyKey),
  complete: (id: number, idempotencyKey?: string) => act(`/bookings/${id}/complete`, "POST", undefined, idempotencyKey),
  dispute: (id: number, input: { reason: DisputeReason; description: string }) => act(`/bookings/${id}/dispute`, "POST", input),
};
