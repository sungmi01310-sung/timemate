/**
 * 재능 등록·신청 정책 (백엔드 backend/src/config/booking.constants.ts 와 같은 값)
 * ※ 화면 검증은 사용자 안내용이고, 최종 검증과 코인 계산은 항상 서버가 한다.
 */
import type { BadgeTone } from "@/components/common";

/** 1회 진행 시간: 1~8시간 (1시간 = 1 Time Coin) */
export const DURATION_HOURS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export const SLOT_STEP_MINUTES = 30;
export const BOOKING_WINDOW_DAYS = 60;

export const TALENT_LIMITS = {
  title: [2, 60],
  summary: [5, 100],
  description: [20, 3000],
  listItems: 10,
  listItemLength: 100,
  location: 50,
  availability: 21,
  blockedDates: 60,
} as const;

export const MESSAGE_LIMITS = [5, 500] as const;
export const REASON_MAX = 200;

export const IMAGE_POLICY = {
  maxBytes: 5 * 1024 * 1024,
  types: ["image/jpeg", "image/png", "image/webp"],
  accept: ".jpg,.jpeg,.png,.webp",
} as const;

export const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/** 30분 단위 시각 목록 (00:00 ~ 24:00) */
export const HALF_HOURS = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
export const toMinute = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/* ── 예약 상태 ─────────────────────────────────────────────── */

export type BookingStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "CANCELLED" | "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "DISPUTED";

/**
 * 상태 표시. ACCEPTED 는 "수락됨" — 코인 잠금 전이므로 "예약 확정"이라고 부르지 않는다.
 * IN_PROGRESS 는 DB 에 저장하지 않는다 → 시작 시각이 지난 CONFIRMED 를 화면에서 "진행 중"으로 표시 (displayStatus)
 */
export const BOOKING_STATUS_META: Record<BookingStatus, { label: string; tone: BadgeTone; description: string }> = {
  PENDING: { label: "수락 대기", tone: "warning", description: "제공자가 신청을 확인하고 있어요." },
  ACCEPTED: { label: "수락됨", tone: "info", description: "제공자가 수락했어요. 신청자가 거래를 확정하면 코인이 잠기고 예약이 확정돼요." },
  REJECTED: { label: "거절됨", tone: "error", description: "제공자가 신청을 거절했어요." },
  CANCELLED: { label: "취소됨", tone: "neutral", description: "신청이 취소되었어요." },
  CONFIRMED: { label: "예약 확정", tone: "navy", description: "코인이 잠기고 예약이 확정되었어요. 시작 전까지 취소하면 전액 반환돼요." },
  IN_PROGRESS: { label: "진행 중", tone: "info", description: "약속한 시간이 시작됐어요. 끝나면 양쪽 모두 완료 확인을 해 주세요." },
  COMPLETED: { label: "완료", tone: "accent", description: "양쪽이 완료를 확인해 코인 정산이 끝났어요." },
  DISPUTED: { label: "문제 신고", tone: "error", description: "문제 신고가 접수되어 정산이 보류되었어요. 운영자 확인 후 처리돼요." },
};

/** 화면 표시용 상태 — 시작 시각이 지난 CONFIRMED 는 "진행 중" (서버 상태는 CONFIRMED 그대로) */
export function displayStatus(b: { status: BookingStatus; startAt: string }, now: number | null): BookingStatus {
  if (b.status === "CONFIRMED" && now !== null && Date.parse(b.startAt) <= now) return "IN_PROGRESS";
  return b.status;
}

/* ── 문제 신고 사유 (백엔드 DisputeReason 과 같은 값) ─── */
export type DisputeReason = "NO_SHOW" | "NOT_AS_DESCRIBED" | "INCOMPLETE" | "MISCONDUCT" | "OTHER";
export const DISPUTE_REASONS: { value: DisputeReason; label: string }[] = [
  { value: "NO_SHOW", label: "상대방이 나타나지 않았어요" },
  { value: "NOT_AS_DESCRIBED", label: "안내된 내용과 달랐어요" },
  { value: "INCOMPLETE", label: "약속한 시간·내용을 다 채우지 못했어요" },
  { value: "MISCONDUCT", label: "부적절한 언행이 있었어요" },
  { value: "OTHER", label: "기타" },
];
export const DISPUTE_DESCRIPTION_LIMITS = [5, 1000] as const;

/* ── KST 시각 표시 (API 는 "2026-12-22T19:00:00+09:00" 형식) ─── */

/** "2026-12-22T19:00:00+09:00" → { date: "2026-12-22", time: "19:00" } (문자열 그대로 사용 → 브라우저 시간대 무관) */
export const splitKstIso = (iso: string) => ({ date: iso.slice(0, 10), time: iso.slice(11, 16) });

/** "2026-12-22" → "12월 22일 (화)" */
export function formatDateKey(dateKey: string, withYear = false) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dow = WEEKDAY_LABELS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${withYear ? `${y}년 ` : ""}${m}월 ${d}일 (${dow})`;
}

/** 시작·종료 ISO → "12월 22일 (화) 19:00 ~ 21:00" */
export function formatBookingRange(startAt: string, endAt: string, withYear = false) {
  const s = splitKstIso(startAt);
  const e = splitKstIso(endAt);
  return `${formatDateKey(s.date, withYear)} ${s.time} ~ ${e.date !== s.date ? `${formatDateKey(e.date)} ` : ""}${e.time}`;
}

/** 서버 응답 시각(+09:00) → "12월 18일 10:05" */
export function formatKstDateTime(iso: string) {
  const { date, time } = splitKstIso(iso);
  return `${formatDateKey(date)} ${time}`;
}
