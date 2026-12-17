/**
 * 재능 등록·수정 마법사의 폼 상태와 단계별 검증
 * (화면 안내용 검증 — 최종 검증은 서버 CreateTalentDTO / TalentService)
 */
import type { CategoryId } from "@/types";
import type { MeetingType, TalentDetailResponse, TalentInput } from "@/lib/api/talents";
import { IMAGE_POLICY, TALENT_LIMITS, toMinute } from "@/lib/booking/policy";

export interface AvailabilityRow {
  key: string;
  dayOfWeek: number;
  start: string;
  end: string;
}

export interface TalentFormState {
  title: string;
  category: CategoryId | "";
  summary: string;
  description: string;
  offerings: string[];
  targets: string[];
  materials: string[];
  process: string[];
  notes: string[];
  hours: number;
  meetingType: MeetingType;
  location: string;
  availability: AvailabilityRow[];
  blockedDates: string[];
}

export const STEPS = ["기본 정보", "상세 소개", "진행 방식", "예약 일정", "대표 이미지"] as const;
export type FormErrors = Partial<Record<string, string>>;

let seq = 0;
export const rowKey = () => `row-${++seq}`;

export const EMPTY_FORM: TalentFormState = {
  title: "",
  category: "",
  summary: "",
  description: "",
  offerings: [],
  targets: [],
  materials: [],
  process: [],
  notes: [],
  hours: 1,
  meetingType: "ONLINE",
  location: "",
  availability: [{ key: "row-init", dayOfWeek: 1, start: "19:00", end: "22:00" }],
  blockedDates: [],
};

export function fromDetail(t: TalentDetailResponse): TalentFormState {
  return {
    title: t.title,
    category: t.category,
    summary: t.summary,
    description: t.description,
    offerings: t.offerings,
    targets: t.targets,
    materials: t.materials,
    process: t.process,
    notes: t.notes,
    hours: t.durationMinutes / 60,
    meetingType: t.meetingType,
    location: t.region ?? "",
    availability: t.schedule.map((s) => ({ key: rowKey(), dayOfWeek: s.day, start: s.start, end: s.end })),
    blockedDates: t.blockedDates,
  };
}

export function toInput(f: TalentFormState): TalentInput {
  return {
    title: f.title.trim(),
    category: f.category as CategoryId,
    summary: f.summary.trim(),
    description: f.description.trim(),
    offerings: f.offerings,
    targets: f.targets,
    materials: f.materials,
    process: f.process,
    notes: f.notes,
    durationMinutes: f.hours * 60,
    meetingType: f.meetingType,
    ...(f.meetingType === "ONLINE" ? {} : { location: f.location.trim() }),
    availability: f.availability.map(({ dayOfWeek, start, end }) => ({ dayOfWeek, start, end })),
    blockedDates: [...f.blockedDates].sort(),
  };
}

const lengthError = (label: string, v: string, [min, max]: readonly [number, number]) =>
  v.trim().length < min || v.trim().length > max ? `${label}은(는) ${min}~${max}자로 입력해 주세요.` : undefined;

export function validateStep(step: number, f: TalentFormState): FormErrors {
  const e: FormErrors = {};
  if (step === 0) {
    e.title = lengthError("제목", f.title, TALENT_LIMITS.title);
    if (!f.category) e.category = "카테고리를 선택해 주세요.";
    e.summary = lengthError("한 줄 소개", f.summary, TALENT_LIMITS.summary);
  }
  if (step === 1) {
    e.description = lengthError("상세 설명", f.description, TALENT_LIMITS.description);
    if (!f.offerings.length) e.offerings = "제공 가능한 내용을 1개 이상 추가해 주세요.";
  }
  if (step === 2) {
    if (f.meetingType !== "ONLINE" && !f.location.trim()) e.location = "오프라인 진행 지역을 입력해 주세요.";
  }
  if (step === 3) {
    const duration = f.hours * 60;
    if (!f.availability.length) e.availability = "예약 가능 시간을 1개 이상 추가해 주세요.";
    for (const r of f.availability) {
      const s = toMinute(r.start);
      const en = toMinute(r.end);
      if (s >= en) e[`row-${r.key}`] = "종료 시간이 시작 시간보다 늦어야 해요.";
      else if (en - s < duration) e[`row-${r.key}`] = `진행 시간(${f.hours}시간)보다 짧아요.`;
      else if (f.availability.some((o) => o.key !== r.key && o.dayOfWeek === r.dayOfWeek && toMinute(o.start) < en && toMinute(o.end) > s)) {
        e[`row-${r.key}`] = "같은 요일에 겹치는 시간이 있어요.";
      }
    }
  }
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as FormErrors;
}

/** 이미지 파일 사전 검사 (서버는 파일 내용으로 다시 검사) */
export function checkImageFile(file: File): string | null {
  if (!(IMAGE_POLICY.types as readonly string[]).includes(file.type)) return "JPG, PNG, WEBP 이미지만 올릴 수 있어요.";
  if (file.size > IMAGE_POLICY.maxBytes) return "이미지는 5MB 이하만 올릴 수 있어요.";
  return null;
}
