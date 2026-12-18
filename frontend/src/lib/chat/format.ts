import { formatDateKey } from "@/lib/booking/policy";

/**
 * 채팅 시각 표시 — 서버가 보낸 KST 문자열(+09:00)을 그대로 잘라 쓴다 (브라우저 시간대와 무관)
 */

/** 지금 시각을 서버와 같은 KST ISO 형식으로 (전송 중 메시지의 임시 시각) */
export const kstNowIso = () => `${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 19)}+09:00`;

/** "2026-12-18T15:05:00+09:00" → "오후 3:05" */
export function chatTime(iso: string) {
  const h = Number(iso.slice(11, 13));
  return `${h < 12 ? "오전" : "오후"} ${h % 12 === 0 ? 12 : h % 12}:${iso.slice(14, 16)}`;
}

/** 날짜 구분선 "2026년 12월 18일 (금)" */
export const chatDayLabel = (iso: string) => formatDateKey(iso.slice(0, 10), true);

/** 목록 시각: 오늘이면 시각, 아니면 "12월 3일" (now 는 useNow — 서버 렌더에서는 날짜로 표시) */
export function roomListTime(iso: string, now: number | null) {
  const today = now === null ? null : new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
  if (today === iso.slice(0, 10)) return chatTime(iso);
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${m}월 ${d}일`;
}
