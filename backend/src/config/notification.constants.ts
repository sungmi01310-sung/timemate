import { NotificationCategory } from '@prisma/client';

export const NOTIFICATION_PAGE_SIZE = 20;
export const NOTIFICATION_PAGE_SIZE_MAX = 50;
/** 유실 복구 — 최근 이 시간 안의 거래 기록만 다시 훑는다 (스케줄러) */
export const NOTIFICATION_SWEEP_HOURS = 24;

/** 예약 리마인더 (승인안 #2) — 확정(CONFIRMED) 예약만 */
export const REMINDER_24H_MS = 24 * 3600_000;
export const REMINDER_1H_MS = 3600_000;

/** 챌린지 알림 시각 (KST, 시) — 서버가 꺼져 있었어도 같은 날 안에서는 다시 시도한다 */
export const CHALLENGE_NOTICE_HOUR = 9;
export const CHALLENGE_CHECKIN_REMIND_HOUR = 20;

/** 수신 설정 키 (STEP 10 MemberPreference.notificationPreferences JSON 확장 — 새 테이블 없음) */
export const NOTIFICATION_PREF_KEYS = ['booking', 'coin', 'chat', 'community', 'challenge', 'reminder'] as const;
export type NotificationPrefKey = (typeof NOTIFICATION_PREF_KEYS)[number];
export type NotificationPrefs = Record<NotificationPrefKey, boolean>;

/**
 * 저장된 JSON → 6개 설정. 없는 값은 켜짐.
 * STEP 10 의 trade 키는 booking·coin 의 기본값으로 이어받는다.
 */
export function readNotificationPrefs(json: unknown): NotificationPrefs {
  const s = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const legacyTrade = bool(s.trade, true);
  return {
    booking: bool(s.booking, legacyTrade),
    coin: bool(s.coin, legacyTrade),
    chat: bool(s.chat, true),
    community: bool(s.community, true),
    challenge: bool(s.challenge, true),
    reminder: bool(s.reminder, true),
  };
}

/** 분류 → 수신 설정 키. SYSTEM(계정 보안)은 끌 수 없다 (승인안 #3) */
export const CATEGORY_PREF: Record<NotificationCategory, NotificationPrefKey | null> = {
  BOOKING: 'booking',
  COIN: 'coin',
  CHAT: 'chat',
  COMMUNITY: 'community',
  CHALLENGE: 'challenge',
  SYSTEM: null,
};
