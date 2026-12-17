/**
 * 서비스 기준 시간대: Asia/Seoul (KST, UTC+9, 서머타임 없음)
 *
 * 저장 규칙
 * - 예약 시각(Booking.startAt/endAt): UTC DateTime 으로 저장 (Prisma/MySQL 기본)
 * - 주간 예약 가능 시간(TalentAvailability): KST 기준 "하루 중 분" (19:00 → 1140)
 * - 예약 불가 날짜(TalentBlockedDate): KST 날짜를 UTC 자정 Date 로 저장 (@db.Date)
 * - API 응답: "2026-12-20T19:00:00+09:00" 처럼 KST 오프셋을 붙인 ISO 문자열
 *
 * 서버 OS 의 시간대 설정과 무관하게 동작하도록 Date.UTC 와 고정 오프셋만 사용한다.
 */
export const SERVICE_TIMEZONE = 'Asia/Seoul';
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DATE_KEY_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

export const hhmmToMinute = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export const minuteToHHmm = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** "2026-12-20" (KST 날짜) + 분 → UTC Date */
export function kstDateTimeToUtc(dateKey: string, minute: number): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, minute) - KST_OFFSET_MS);
}

/** UTC Date → KST 날짜·분·요일 */
export function toKstParts(date: Date) {
  const k = new Date(date.getTime() + KST_OFFSET_MS);
  return {
    dateKey: k.toISOString().slice(0, 10),
    minute: k.getUTCHours() * 60 + k.getUTCMinutes(),
    dayOfWeek: k.getUTCDay(),
  };
}

/** UTC Date → "YYYY-MM-DDTHH:mm:ss+09:00" */
export function toKstIso(date: Date) {
  const k = new Date(date.getTime() + KST_OFFSET_MS);
  return `${k.toISOString().slice(0, 19)}+09:00`;
}

/** KST 날짜 문자열 → @db.Date 저장용 (UTC 자정) */
export const dateKeyToDbDate = (dateKey: string) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** @db.Date 값 → "YYYY-MM-DD" */
export const dbDateToKey = (date: Date) => date.toISOString().slice(0, 10);

/** 실제 존재하는 날짜인지 (2026-02-30 같은 값 차단) */
export const isValidDateKey = (dateKey: string) =>
  DATE_KEY_REGEX.test(dateKey) && dbDateToKey(dateKeyToDbDate(dateKey)) === dateKey;

/** dateKey 에 n 일 더하기 */
export const addDays = (dateKey: string, n: number) => dbDateToKey(new Date(dateKeyToDbDate(dateKey).getTime() + n * DAY_MS));

/** 오늘(KST) 날짜 */
export const todayKst = (now = new Date()) => toKstParts(now).dateKey;

/** dateKey 의 요일 (0=일) */
export const dayOfWeekOf = (dateKey: string) => dateKeyToDbDate(dateKey).getUTCDay();

/** 두 날짜 사이 일수 (to - from) */
export const diffDays = (from: string, to: string) => Math.round((dateKeyToDbDate(to).getTime() - dateKeyToDbDate(from).getTime()) / DAY_MS);
