import { BookingStatus } from '@prisma/client';

/** 재능·예약 정책 — 프론트(frontend/src/lib/booking/policy.ts)와 맞춘다 */

/** 1회 진행 시간: 60분 단위, 1~8시간 (1시간 = 1 TC, 코인은 정수) */
export const DURATION_OPTIONS = [60, 120, 180, 240, 300, 360, 420, 480] as const;
export const MINUTES_PER_COIN = 60;

/** 코인 계산은 항상 서버에서, 정수 나눗셈으로 (부동소수점 사용 X) */
export const coinOf = (durationMinutes: number) => durationMinutes / MINUTES_PER_COIN;

/** 예약 시작 시각 간격 (분) — 예약 가능 시간대 안에서 30분 단위로 시작 가능 */
export const SLOT_STEP_MINUTES = 30;

/** 오늘부터 며칠 뒤까지 예약 가능 */
export const BOOKING_WINDOW_DAYS = 60;

/** 일정 조회 최대 범위 */
export const AVAILABILITY_MAX_RANGE_DAYS = 62;

/**
 * 시간대를 "점유"하는 예약 상태 — 이 상태의 예약과 겹치는 신청은 받을 수 없다.
 * DISPUTED(분쟁 중)도 해결 전까지 그 시간대를 점유한 것으로 본다.
 * (IN_PROGRESS 는 DB 에 저장하지 않는다 — 시작 시각이 지난 CONFIRMED 를 화면에서 "진행 중"으로 표시)
 */
export const ACTIVE_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.ACCEPTED,
  BookingStatus.CONFIRMED,
  BookingStatus.IN_PROGRESS,
  BookingStatus.DISPUTED,
];

/** 이미지 업로드 */
export const TALENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const TALENT_IMAGE_DIR = 'talents';
