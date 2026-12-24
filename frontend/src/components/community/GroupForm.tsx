"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, X } from "lucide-react";
import { Button, Input, Select, Textarea, UploadProgress } from "@/components/common";
import { FormAlert } from "@/components/auth/AuthUI";
import { ApiError } from "@/lib/api/client";
import { deletePendingImage, uploadPostImage } from "@/lib/api/community";
import { createGroup, JOIN_POLICY_LABEL, MEETING_LABEL, type GroupInput, type JoinPolicy, type MeetingType } from "@/lib/community/groups";
import { cx } from "@/lib/format";
import { useImageUpload } from "@/lib/useImageUpload";
import { useNow } from "@/lib/useNow";
import { CATEGORIES, type CategoryId } from "@/types";
import { toast } from "@/store/toastStore";

/** KST 기준 날짜 문자열 (서버와 같은 기준) */
const kstDate = (ms: number, addDays = 0) => new Date(ms + 9 * 3600e3 + addDays * 864e5).toISOString().slice(0, 10);

type Errors = Partial<Record<keyof GroupInput | "dates", string>>;

function validate(f: GroupInput, today: string): Errors {
  const e: Errors = {};
  if (f.title.trim().length < 2) e.title = "모임 이름은 2~60자로 입력해 주세요.";
  if (f.summary.trim().length < 5) e.summary = "한 줄 소개는 5~120자로 입력해 주세요.";
  if (f.description.trim().length < 20) e.description = "상세 소개는 20자 이상 입력해 주세요.";
  if (f.goal.trim().length < 2) e.goal = "목표를 입력해 주세요.";
  if (f.schedule.trim().length < 2) e.schedule = "진행 일정을 입력해 주세요. (예: 매주 화 20:00)";
  if (!(f.maxMembers >= 2 && f.maxMembers <= 50)) e.maxMembers = "정원은 모임장 포함 2~50명이에요.";
  if (f.meetingType !== "ONLINE" && !f.location?.trim()) e.location = "오프라인 모임은 지역을 입력해 주세요.";
  if (!f.startDate || !f.endDate || !f.recruitUntil) e.dates = "날짜를 모두 선택해 주세요.";
  else if (f.startDate <= today) e.dates = "시작일은 내일 이후로 정해 주세요.";
  else if (f.recruitUntil < today || f.recruitUntil > f.startDate) e.dates = "모집 마감일은 오늘 ~ 시작일 사이로 정해 주세요.";
  else if (f.endDate < f.startDate) e.dates = "종료일은 시작일 이후여야 해요.";
  return e;
}

/** 모임 만들기 — 최종 검증(날짜·정원)은 서버가 다시 한다 */
export function GroupForm() {
  const router = useRouter();
  const now = useNow();
  const today = now ? kstDate(now) : "";
  const [f, setF] = useState<GroupInput>({
    title: "",
    category: "dev",
    summary: "",
    description: "",
    goal: "",
    target: null,
    maxMembers: 6,
    meetingType: "ONLINE",
    location: null,
    startDate: "",
    endDate: "",
    recruitUntil: "",
    schedule: "",
    joinPolicy: "APPROVAL",
  });
  const [image, setImage] = useState<{ id: number; url: string } | null>(null);
  // 업로드 → 서버 검사 → 첨부 대기 이미지 등록 (진행률·취소·재시도는 useImageUpload)
  const up = useImageUpload("GROUP", (file, opts) => uploadPostImage(file, "GROUP", opts));
  const uploading = up.busy;
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const set = (p: Partial<GroupInput>) => setF((s) => ({ ...s, ...p }));

  const accept = (img: { id: number; url: string } | null) => {
    if (!img) return; // 실패·취소 — 안내는 UploadProgress 가 보여 준다
    if (image) void deletePendingImage(image.id).catch(() => undefined);
    setImage(img);
    up.reset();
  };
  const pickImage = async (file?: File) => {
    if (file) accept(await up.start(file));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lock.current || !today) return;
    const errs = validate(f, today);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    lock.current = true;
    setSubmitting(true);
    setServerError(null);
    try {
      const g = await createGroup({ ...f, target: f.target?.trim() || null, location: f.meetingType === "ONLINE" ? null : f.location, imageId: image?.id });
      toast.success("모임을 만들었어요.");
      router.replace(`/community/groups/${g.id}`);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "모임을 만들지 못했어요. 잠시 후 다시 시도해 주세요.");
      lock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {serverError && <FormAlert>{serverError}</FormAlert>}
      <Input label="모임 이름" required maxLength={60} value={f.title} error={errors.title} onChange={(e) => set({ title: e.target.value })} placeholder="예: 포토샵 왕초보 4주 완성 스터디" />
      <Select label="카테고리" required value={f.category} onChange={(e) => set({ category: e.target.value as CategoryId })} options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} />
      <Input label="한 줄 소개" required maxLength={120} value={f.summary} error={errors.summary} onChange={(e) => set({ summary: e.target.value })} placeholder="예: 매주 과제 하나씩, 함께 피드백해요" />
      <Textarea label="상세 소개" required rows={6} maxLength={5000} showCount value={f.description} error={errors.description} onChange={(e) => set({ description: e.target.value })} placeholder="어떤 모임인지, 어떻게 진행하는지 알려 주세요." />
      <Input label="목표" required maxLength={500} value={f.goal} error={errors.goal} onChange={(e) => set({ goal: e.target.value })} placeholder="예: 4주 뒤 나만의 포스터 1장 완성" />
      <Input label="추천 대상 (선택)" maxLength={300} value={f.target ?? ""} onChange={(e) => set({ target: e.target.value })} placeholder="예: 포토샵을 설치만 해 둔 분" />

      <div>
        <p className="mb-2 text-body-md font-semibold">대표 이미지 (선택)</p>
        <div className="flex items-center gap-3">
          {image ? (
            <div className="relative h-24 w-40 overflow-hidden rounded-md border border-divider">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt="대표 이미지" className="size-full object-cover" />
              <button type="button" aria-label="대표 이미지 삭제" onClick={() => (void deletePendingImage(image.id).catch(() => undefined), setImage(null))} className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/60 text-white">
                <X size={14} />
              </button>
            </div>
          ) : (
            <label className="grid h-24 w-40 cursor-pointer place-items-center rounded-md border border-dashed border-border text-caption text-fg-muted hover:border-point has-focus-visible:ring-2 has-focus-visible:ring-point">
              <span className="flex flex-col items-center gap-1">
                <ImagePlus size={20} aria-hidden />
                {uploading ? "올리는 중…" : "이미지 추가"}
              </span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => (void pickImage(e.target.files?.[0]), (e.target.value = ""))} />
            </label>
          )}
          <p className="text-caption text-fg-muted">없으면 카테고리 기본 이미지가 보여요.</p>
        </div>
        <UploadProgress state={up.state} onCancel={up.cancel} onRetry={() => void up.retry().then(accept)} className="mt-2 max-w-sm" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="정원 (모임장 포함)" required type="number" min={2} max={50} value={String(f.maxMembers)} error={errors.maxMembers} onChange={(e) => set({ maxMembers: Number(e.target.value) })} />
        <Input label="진행 일정" required maxLength={200} value={f.schedule} error={errors.schedule} onChange={(e) => set({ schedule: e.target.value })} placeholder="예: 매주 화·목 20:00" />
      </div>

      <fieldset>
        <legend className="mb-2 text-body-md font-semibold">진행 방식</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {(Object.keys(MEETING_LABEL) as MeetingType[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={f.meetingType === m} onClick={() => set({ meetingType: m })} className={cx("h-10 rounded-full border px-4 text-body-sm font-medium", f.meetingType === m ? "border-transparent bg-tab-active text-white" : "border-divider bg-surface hover:border-point")}>
              {MEETING_LABEL[m]}
            </button>
          ))}
        </div>
      </fieldset>
      {f.meetingType !== "ONLINE" && <Input label="지역" required maxLength={50} value={f.location ?? ""} error={errors.location} onChange={(e) => set({ location: e.target.value })} placeholder="예: 서울 마포구" />}

      <fieldset>
        <legend className="mb-2 text-body-md font-semibold">일정 (한국 시간 기준)</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="모집 마감일" type="date" min={today} value={f.recruitUntil} onChange={(e) => set({ recruitUntil: e.target.value })} />
          <Input label="시작일" type="date" min={today ? kstDate(now!, 1) : undefined} value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          <Input label="종료일" type="date" min={f.startDate || today} value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} />
        </div>
        {errors.dates && (
          <p role="alert" className="mt-2 text-caption text-error">
            {errors.dates}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-body-md font-semibold">참여 방식</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {(Object.keys(JOIN_POLICY_LABEL) as JoinPolicy[]).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={f.joinPolicy === p} onClick={() => set({ joinPolicy: p })} className={cx("h-10 rounded-full border px-4 text-body-sm font-medium", f.joinPolicy === p ? "border-transparent bg-tab-active text-white" : "border-divider bg-surface hover:border-point")}>
              {JOIN_POLICY_LABEL[p]}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="flex gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={submitting}>
          취소
        </Button>
        <Button type="submit" fullWidth loading={submitting} disabled={submitting || uploading || !today} className="sm:ml-auto sm:w-40">
          모임 만들기
        </Button>
      </div>
    </form>
  );
}
