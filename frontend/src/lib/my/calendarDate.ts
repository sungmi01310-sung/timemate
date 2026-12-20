import type { CalendarEvent } from "@/lib/api/my";

/**
 * 캘린더 날짜 계산 — 모든 날짜는 KST "YYYY-MM-DD" 문자열로 다룬다.
 * 브라우저 시간대와 무관하도록 Date 는 UTC 기준으로만 사용한다 (서버 응답도 +09:00 문자열).
 */
const DAY = 86_400_000;
const toDate = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const toKey = (d: Date) => d.toISOString().slice(0, 10);

export const addDaysKey = (k: string, n: number) => toKey(new Date(toDate(k).getTime() + n * DAY));
export const dowOf = (k: string) => toDate(k).getUTCDay();
export const todayKstKey = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
export const monthOf = (k: string) => k.slice(0, 7);
export const addMonths = (k: string, n: number) => {
  const d = toDate(`${k.slice(0, 7)}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return toKey(d);
};
export const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY);

/** 월간 화면: 1일이 속한 주의 일요일부터 6주(42일) */
export function monthGrid(anchor: string) {
  const first = `${anchor.slice(0, 7)}-01`;
  const start = addDaysKey(first, -dowOf(first));
  return Array.from({ length: 42 }, (_, i) => addDaysKey(start, i));
}

/** 주간 화면: 그 날짜가 속한 주 (일~토) */
export function weekDays(anchor: string) {
  const start = addDaysKey(anchor, -dowOf(anchor));
  return Array.from({ length: 7 }, (_, i) => addDaysKey(start, i));
}

/** 일정이 걸쳐 있는 KST 날짜들 (종일 일정의 endAt 은 다음 날 00:00, 시간 일정이 00:00 에 끝나도 그날은 제외) */
export function eventDays(e: CalendarEvent) {
  const start = e.startAt.slice(0, 10);
  const endKey = e.endAt.slice(0, 10);
  const endsAtMidnight = e.endAt.slice(11, 16) === "00:00";
  const last = endsAtMidnight && endKey > start ? addDaysKey(endKey, -1) : endKey;
  const n = Math.max(0, daysBetween(start, last));
  return Array.from({ length: n + 1 }, (_, i) => addDaysKey(start, i));
}

/** 날짜 → 그날 일정 목록 (종일 먼저, 그다음 시작 시간순) */
export function groupByDay(events: CalendarEvent[]) {
  const map = new Map<string, CalendarEvent[]>();
  for (const e of events) for (const d of eventDays(e)) map.set(d, [...(map.get(d) ?? []), e]);
  for (const list of map.values()) list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startAt.localeCompare(b.startAt));
  return map;
}

export const formatMonthTitle = (k: string) => `${Number(k.slice(0, 4))}년 ${Number(k.slice(5, 7))}월`;
