/** 통계 기간 (STEP 11) — 7일 / 30일 / 3개월 / 올해 / 전체 / 사용자 지정 */
export const STAT_PERIODS = ['7d', '30d', '90d', 'year', 'all', 'custom'] as const;
export type StatPeriod = (typeof STAT_PERIODS)[number];
export type StatBucket = 'day' | 'week' | 'month';

/** 사용자 지정 기간 최대 길이 (일) */
export const STAT_CUSTOM_MAX_DAYS = 366;
/** 활동 히트맵 — 최근 53주 (일요일 시작) */
export const HEATMAP_WEEKS = 53;
/** 공개 통계 Redis 캐시 (승인안 #5 — 10분, 장애 시 MySQL 에서 바로 계산) */
export const PUBLIC_STATS_CACHE_SECONDS = 600;
export const PUBLIC_STATS_CACHE_KEY = 'cache:statistics:public-summary';

/** 배지 (승인안 #6) — 저장 테이블 없이 실제 기록으로 계산. 배지로 Time Coin 을 지급하지 않는다 */
export const BADGES = [
  { code: 'FIRST_EXCHANGE', label: '첫 교환', description: '재능 교환을 처음으로 완료했어요', target: 1, unit: '회' },
  { code: 'PROVIDER_10H', label: '나눔 10시간', description: '내 재능을 10시간 나눴어요', target: 600, unit: '분' },
  { code: 'EXCHANGE_50H', label: '교환 50시간', description: '나누고 배운 시간이 50시간이 됐어요', target: 3000, unit: '분' },
  { code: 'FIRST_STUDY', label: '첫 스터디', description: '스터디·모임에 처음 함께했어요', target: 1, unit: '회' },
  { code: 'FIRST_CHALLENGE', label: '첫 챌린지 완주', description: '챌린지 목표 인증 횟수를 처음 채웠어요', target: 1, unit: '회' },
  { code: 'STREAK_7', label: '7일 연속 활동', description: '7일 연속으로 성장 활동을 했어요', target: 7, unit: '일' },
] as const;
export type BadgeCode = (typeof BADGES)[number]['code'];
