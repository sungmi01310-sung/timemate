/**
 * 캘린더 정책 (STEP 10)
 * - 한 번에 조회할 수 있는 최대 기간: 62일 (월간 화면 6주 = 42일 + 여유)
 * - 개인 일정 최대 길이: 31일
 * - 대시보드 "다가오는 일정": 오늘부터 14일
 */
export const CALENDAR_MAX_RANGE_DAYS = 62;
export const PERSONAL_EVENT_MAX_DAYS = 31;
export const UPCOMING_DAYS = 14;
export const UPCOMING_LIMIT = 6;

export const CALENDAR_SOURCE = ['BOOKING', 'STUDY_GROUP', 'CHALLENGE', 'PERSONAL'] as const;
export type CalendarSourceType = (typeof CALENDAR_SOURCE)[number];

/** 화면 색상 구분 — 재능=민트, 스터디=시안, 챌린지=다크블루, 개인=그레이 */
export const CALENDAR_COLOR = { BOOKING: 'TALENT', STUDY_GROUP: 'STUDY', CHALLENGE: 'CHALLENGE', PERSONAL: 'PERSONAL' } as const;
export type CalendarColorType = (typeof CALENDAR_COLOR)[CalendarSourceType];
