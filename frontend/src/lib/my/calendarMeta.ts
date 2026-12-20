import { CalendarHeart, Flag, Handshake, Users, type LucideIcon } from "lucide-react";
import type { CalendarColorType, CalendarEvent } from "@/lib/api/my";
import { BOOKING_STATUS_META, type BookingStatus } from "@/lib/booking/policy";

/**
 * 일정 유형별 표시 — 색만으로 구분하지 않도록 아이콘 + 이름을 항상 함께 쓴다.
 * 재능=민트(Point) · 스터디=시안(Sub) · 챌린지=다크블루(Secondary) · 개인=그레이
 * bar: 일정 막대 배경 / dot: 점·왼쪽 띠 / text: 막대 위 글자 (모두 명도 대비 확인한 디자인 토큰)
 */
export const CALENDAR_TYPE_META: Record<CalendarColorType, { label: string; icon: LucideIcon; bar: string; dot: string; text: string }> = {
  TALENT: { label: "재능 교환", icon: Handshake, bar: "bg-point-soft", dot: "bg-point", text: "text-point-strong" },
  STUDY: { label: "스터디", icon: Users, bar: "bg-sub-soft", dot: "bg-sub", text: "text-sub-strong" },
  CHALLENGE: { label: "챌린지", icon: Flag, bar: "bg-secondary-soft", dot: "bg-secondary", text: "text-secondary" },
  PERSONAL: { label: "개인 일정", icon: CalendarHeart, bar: "bg-gray-100", dot: "bg-gray-500", text: "text-fg-secondary" },
};

const GROUP_STATUS: Record<string, string> = { RECRUITING: "모집 중", CLOSED: "모집 마감", IN_PROGRESS: "진행 중", COMPLETED: "종료", CANCELLED: "취소" };
const CHALLENGE_STATUS: Record<string, string> = { UPCOMING: "시작 전", ONGOING: "진행 중", ENDED: "종료" };

/** 일정 상태 문구 — 예약 ACCEPTED 는 "확정 대기" */
export function eventStatusLabel(e: CalendarEvent): string | null {
  if (e.sourceType === "BOOKING") return e.tentative ? "확정 대기" : (BOOKING_STATUS_META[e.status as BookingStatus]?.label ?? e.status);
  if (e.sourceType === "STUDY_GROUP") return GROUP_STATUS[e.status] ?? null;
  if (e.sourceType === "CHALLENGE") return CHALLENGE_STATUS[e.status] ?? null;
  return null;
}

/** "2026-12-24T19:00:00+09:00" → "19:00" (문자열 그대로 → 브라우저 시간대와 무관하게 KST) */
export const kstTime = (iso: string) => iso.slice(11, 16);
export const kstDate = (iso: string) => iso.slice(0, 10);

/** 종일 일정의 마지막 날 (endAt 은 다음 날 00:00 이라 하루 뺀다) */
export function lastDayOf(e: CalendarEvent) {
  if (!e.allDay) return kstDate(e.endAt);
  const [y, m, d] = kstDate(e.endAt).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return t.toISOString().slice(0, 10);
}
