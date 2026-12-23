import { cx } from "@/lib/format";
import type { WeeklySlot } from "@/types";

export const WEEK_DAYS = [
  { day: 1, label: "월" },
  { day: 2, label: "화" },
  { day: 3, label: "수" },
  { day: 4, label: "목" },
  { day: 5, label: "금" },
  { day: 6, label: "토" },
  { day: 0, label: "일" },
] as const;

/** 시간 구간 길이(시간) — "19:00"~"22:00" → 3 */
const spanHours = (s: WeeklySlot) => {
  const [sh, sm] = s.start.split(":").map(Number);
  const [eh, em] = s.end.split(":").map(Number);
  return (eh * 60 + em - (sh * 60 + sm)) / 60;
};

/** 실제로 1회 진행이 가능한 구간만 (구간 길이 ≥ 소요 시간) */
export const usableSlots = (schedule: WeeklySlot[], hours: number) => schedule.filter((s) => spanHours(s) >= hours);

/** 예약 패널용 요약 — "월 · 수 · 토" (가능한 요일이 없으면 null) */
export function openDaysLabel(schedule: WeeklySlot[], hours: number) {
  const open = usableSlots(schedule, hours);
  const days = WEEK_DAYS.filter((d) => open.some((s) => s.day === d.day)).map((d) => d.label);
  return days.length ? days.join(" · ") : null;
}

/**
 * 재능 상세 전용 주간 일정 (조회 전용).
 * 요일을 한 줄씩 나열하고 가능한 시간만 진하게 — 상자를 반복하지 않는 표 형태.
 * (등록 폼 미리보기는 기존 ScheduleTable 을 그대로 쓴다)
 */
export function DetailSchedule({ schedule, hours }: { schedule: WeeklySlot[]; hours: number }) {
  if (!schedule.length) {
    return <p className="rounded-md bg-gray-100 px-5 py-6 text-body-md text-fg-muted">등록된 일정이 없어요. 신청 시 메시지로 일정을 조율해 주세요.</p>;
  }
  const open = usableSlots(schedule, hours);
  return (
    <ul aria-label="요일별 제공 가능 시간" className="border-t border-fg">
      {WEEK_DAYS.map(({ day, label }) => {
        const slots = open.filter((s) => s.day === day);
        return (
          <li key={day} className="flex items-center gap-6 border-b border-divider py-3.5">
            <span className={cx("w-6 text-body-md font-bold", slots.length ? (day === 0 ? "text-error" : day === 6 ? "text-sub-strong" : "text-fg") : "text-fg-disabled")}>{label}</span>
            {slots.length ? (
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {slots.map((s) => (
                  <span key={s.start} className="text-body-md font-semibold text-fg tabular-nums">
                    {s.start}
                    <span className="mx-1 font-normal text-fg-muted">~</span>
                    {s.end}
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-body-md text-fg-disabled">진행하지 않아요</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
