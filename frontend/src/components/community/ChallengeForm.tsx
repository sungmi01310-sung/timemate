"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, X } from "lucide-react";
import { Button, Input, Select, Textarea, UploadProgress } from "@/components/common";
import { FormAlert } from "@/components/auth/AuthUI";
import { ApiError } from "@/lib/api/client";
import { deletePendingImage, uploadPostImage } from "@/lib/api/community";
import { useImageUpload } from "@/lib/useImageUpload";
import { createChallenge, type ChallengeInput } from "@/lib/community/challenges";
import { useNow } from "@/lib/useNow";
import { CATEGORIES, type CategoryId } from "@/types";
import { toast } from "@/store/toastStore";

const kstDate = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const MAX_DAYS = 180;
/** 시작·종료 포함 일수 */
export const spanDays = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;

type Errors = Partial<Record<keyof ChallengeInput | "dates", string>>;

function validate(f: ChallengeInput, today: string): Errors {
  const e: Errors = {};
  if (f.title.trim().length < 2) e.title = "챌린지 이름은 2~60자로 입력해 주세요.";
  if (f.description.trim().length < 10) e.description = "소개는 10자 이상 입력해 주세요.";
  if (f.goal.trim().length < 2) e.goal = "목표를 입력해 주세요.";
  if (f.certMethod.trim().length < 2) e.certMethod = "인증 방법을 입력해 주세요.";
  if (!f.startDate || !f.endDate) e.dates = "시작일과 종료일을 선택해 주세요.";
  else if (f.startDate < today) e.dates = "시작일은 오늘 이후로 정해 주세요.";
  else if (f.endDate < f.startDate) e.dates = "종료일은 시작일 이후여야 해요.";
  else if (spanDays(f.startDate, f.endDate) > MAX_DAYS) e.dates = `기간은 최대 ${MAX_DAYS}일이에요.`;
  else if (!(Number.isInteger(f.targetCount) && f.targetCount >= 1 && f.targetCount <= spanDays(f.startDate, f.endDate)))
    e.targetCount = `목표 인증 횟수는 1 ~ ${spanDays(f.startDate, f.endDate)}회 사이로 정해 주세요. (하루 1회)`;
  return e;
}

/** 챌린지 만들기 — 날짜·횟수 최종 검증은 서버가 다시 한다 */
export function ChallengeForm() {
  const router = useRouter();
  const now = useNow();
  const today = now ? kstDate(now) : "";
  const [f, setF] = useState<ChallengeInput>({ title: "", category: "language", description: "", goal: "", certMethod: "", startDate: "", endDate: "", targetCount: 10 });
  const [image, setImage] = useState<{ id: number; url: string } | null>(null);
  // 업로드 → 서버 검사 → 첨부 대기 이미지 등록 (진행률·취소·재시도는 useImageUpload)
  const up = useImageUpload("CHALLENGE", (file, opts) => uploadPostImage(file, "CHALLENGE", opts));
  const uploading = up.busy;
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const set = (p: Partial<ChallengeInput>) => setF((s) => ({ ...s, ...p }));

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
      const c = await createChallenge({ ...f, imageId: image?.id });
      toast.success("챌린지를 만들었어요.");
      router.replace(`/community/challenges/${c.id}`);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "챌린지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.");
      lock.current = false;
      setSubmitting(false);
    }
  };

  const days = f.startDate && f.endDate && f.endDate >= f.startDate ? spanDays(f.startDate, f.endDate) : null;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {serverError && <FormAlert>{serverError}</FormAlert>}
      <Input label="챌린지 이름" required maxLength={60} value={f.title} error={errors.title} onChange={(e) => set({ title: e.target.value })} placeholder="예: 하루 30분 영어 쉐도잉" />
      <Select label="카테고리" required value={f.category} onChange={(e) => set({ category: e.target.value as CategoryId })} options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} />
      <Textarea label="소개" required rows={5} maxLength={3000} showCount value={f.description} error={errors.description} onChange={(e) => set({ description: e.target.value })} placeholder="어떤 챌린지인지, 왜 함께하면 좋은지 알려 주세요." />
      <Input label="목표" required maxLength={200} value={f.goal} error={errors.goal} onChange={(e) => set({ goal: e.target.value })} placeholder="예: 3주 동안 15번 인증하기" />
      <Input label="인증 방법" required maxLength={300} value={f.certMethod} error={errors.certMethod} onChange={(e) => set({ certMethod: e.target.value })} placeholder="예: 쉐도잉한 문장과 느낀 점을 적어 주세요." />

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

      <fieldset>
        <legend className="mb-2 text-body-md font-semibold">기간 (한국 시간 기준, 최대 {MAX_DAYS}일)</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="시작일" type="date" min={today} value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          <Input label="종료일" type="date" min={f.startDate || today} value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} />
          <Input
            label="목표 인증 횟수"
            type="number"
            min={1}
            max={days ?? MAX_DAYS}
            value={String(f.targetCount)}
            error={errors.targetCount}
            hint={days ? `기간 ${days}일 · 하루 1회 인증` : "하루에 한 번 인증할 수 있어요."}
            onChange={(e) => set({ targetCount: Number(e.target.value) })}
          />
        </div>
        {errors.dates && (
          <p role="alert" className="mt-2 text-caption text-error">
            {errors.dates}
          </p>
        )}
      </fieldset>

      <div className="flex gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={() => router.back()} disabled={submitting}>
          취소
        </Button>
        <Button type="submit" fullWidth loading={submitting} disabled={submitting || uploading || !today} className="sm:ml-auto sm:w-40">
          챌린지 만들기
        </Button>
      </div>
    </form>
  );
}
