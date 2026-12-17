import { SLOT_STEP_MINUTES } from '../../config/booking.constants.js';
import { addDays, dayOfWeekOf, diffDays, kstDateTimeToUtc, minuteToHHmm, toKstIso } from './kst-time.util.js';

/**
 * 예약 슬롯 계산 (순수 함수 — DB 없이 단위 테스트 가능)
 *
 * 규칙
 * - 주간 가능 시간대 [start, end) 안에서 30분 간격으로 시작, 시작 + 진행시간 ≤ end
 * - 예약 불가 날짜는 슬롯 없음
 * - 현재 시각 이전 시작 슬롯은 제외
 * - 이미 점유된 시간(PENDING·ACCEPTED 등)과 겹치면 available=false
 */
export interface WeeklyRule {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
}

export interface Interval {
  startAt: Date;
  endAt: Date;
}

/** 두 구간이 겹치는가: aStart < bEnd && aEnd > bStart (끝과 시작이 맞닿는 건 허용) */
export const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) =>
  aStart.getTime() < bEnd.getTime() && aEnd.getTime() > bStart.getTime();

/** 해당 요일 규칙 안에서 minute 에 시작해 duration 동안 진행할 수 있는가 */
export const fitsWeeklyRule = (rules: WeeklyRule[], dayOfWeek: number, minute: number, duration: number) =>
  minute % SLOT_STEP_MINUTES === 0 &&
  rules.some((r) => r.dayOfWeek === dayOfWeek && r.startMinute <= minute && minute + duration <= r.endMinute);

/**
 * 주간 가능 시간 검증 — 문제가 있으면 오류 메시지, 없으면 null
 */
export function validateWeeklyRules(rules: WeeklyRule[], duration: number): string | null {
  for (const r of rules) {
    if (r.startMinute % SLOT_STEP_MINUTES !== 0 || r.endMinute % SLOT_STEP_MINUTES !== 0) {
      return '예약 가능 시간은 30분 단위로 설정해 주세요.';
    }
    if (r.startMinute >= r.endMinute) return '예약 가능 시간의 종료 시각은 시작 시각보다 늦어야 해요.';
    if (r.endMinute - r.startMinute < duration) {
      return `예약 가능 시간대는 1회 진행 시간(${duration / 60}시간) 이상이어야 해요.`;
    }
  }
  const sorted = [...rules].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (prev.dayOfWeek === cur.dayOfWeek && cur.startMinute < prev.endMinute) {
      return '같은 요일에 겹치는 예약 가능 시간이 있어요.';
    }
  }
  return null;
}

export function buildDaySlots(params: {
  from: string;
  to: string;
  rules: WeeklyRule[];
  blockedDates: Set<string>;
  busy: Interval[];
  duration: number;
  now: Date;
}) {
  const { from, to, rules, blockedDates, busy, duration, now } = params;
  const days = [];
  for (let i = 0; i <= diffDays(from, to); i++) {
    const date = addDays(from, i);
    const dayOfWeek = dayOfWeekOf(date);
    const blocked = blockedDates.has(date);
    const slots = [];
    if (!blocked) {
      for (const rule of rules.filter((r) => r.dayOfWeek === dayOfWeek)) {
        for (let m = rule.startMinute; m + duration <= rule.endMinute; m += SLOT_STEP_MINUTES) {
          const startAt = kstDateTimeToUtc(date, m);
          if (startAt.getTime() <= now.getTime()) continue;
          const endAt = new Date(startAt.getTime() + duration * 60_000);
          slots.push({
            startAt: toKstIso(startAt),
            endAt: toKstIso(endAt),
            time: minuteToHHmm(m),
            available: !busy.some((b) => overlaps(startAt, endAt, b.startAt, b.endAt)),
          });
        }
      }
    }
    days.push({ date, dayOfWeek, blocked, slots });
  }
  return days;
}
