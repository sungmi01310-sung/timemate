"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CalendarX, CheckCircle2, ImagePlus, MapPin, Monitor, Plus, Trash2, X } from "lucide-react";
import { Badge, Button, Chip, ConfirmModal, Input, Select, Textarea, UploadProgress } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { FormAlert, StepIndicator } from "@/components/auth/AuthUI";
import { ScheduleTable } from "@/components/talents/ScheduleTable";
import { ApiError } from "@/lib/api/client";
import type { UploadState } from "@/lib/useImageUpload";
import {
  createTalent,
  deactivateTalent,
  removeTalentImage,
  updateTalent,
  uploadTalentImage,
  type MeetingType,
  type TalentDetailResponse,
} from "@/lib/api/talents";
import { DURATION_HOURS, HALF_HOURS, IMAGE_POLICY, TALENT_LIMITS, WEEKDAY_LABELS, formatDateKey } from "@/lib/booking/policy";
import { cx } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { CATEGORIES, TRADE_MODE_LABEL, categoryLabel, type TradeMode } from "@/types";
import { toast } from "@/store/toastStore";
import {
  EMPTY_FORM,
  STEPS,
  checkImageFile,
  fromDetail,
  rowKey,
  toInput,
  validateStep,
  type FormErrors,
  type TalentFormState,
} from "./talentFormModel";

const MEETING_OPTIONS: { value: MeetingType; mode: TradeMode; desc: string }[] = [
  { value: "ONLINE", mode: "online", desc: "화상 통화·화면 공유로 진행" },
  { value: "OFFLINE", mode: "offline", desc: "정해진 지역에서 만나서 진행" },
  { value: "BOTH", mode: "both", desc: "신청자가 온·오프라인 중 선택" },
];

/** 한 줄씩 추가하는 항목 목록 (제공 내용, 준비물 등) */
function ListEditor({ label, items, onChange, placeholder, error, required }: { label: string; items: string[]; onChange: (v: string[]) => void; placeholder: string; error?: string; required?: boolean }) {
  const [draft, setDraft] = useState("");
  const full = items.length >= TALENT_LIMITS.listItems;
  const add = () => {
    const v = draft.trim();
    if (!v || full || items.includes(v)) return;
    onChange([...items, v]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-2">
      <Input
        label={label}
        required={required}
        value={draft}
        maxLength={TALENT_LIMITS.listItemLength}
        placeholder={full ? `최대 ${TALENT_LIMITS.listItems}개까지 추가할 수 있어요` : placeholder}
        disabled={full}
        error={error}
        hint={`Enter 또는 추가 버튼 · ${items.length}/${TALENT_LIMITS.listItems}`}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            add();
          }
        }}
        rightSlot={
          <Button type="button" size="sm" variant="secondary" onClick={add} disabled={!draft.trim() || full}>
            추가
          </Button>
        }
      />
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {items.map((it) => (
            <li key={it} className="inline-flex max-w-full items-center gap-1 rounded-full bg-gray-100 py-1 pr-1 pl-3 text-body-sm">
              <span className="truncate">{it}</span>
              <button type="button" aria-label={`${it} 삭제`} onClick={() => onChange(items.filter((x) => x !== it))} className="flex size-6 items-center justify-center rounded-full text-fg-muted hover:bg-gray-200 hover:text-fg">
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StepTitle({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="mb-6">
      <h2 className="text-h2">{title}</h2>
      <p className="mt-1 text-body-sm text-fg-muted">{desc}</p>
    </div>
  );
}

function InfoBlock({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="mb-1.5 text-label">{title}</h4>
      <ul className="flex flex-col gap-1 text-body-sm text-fg-secondary">
        {items.map((i) => (
          <li key={i}>· {i}</li>
        ))}
      </ul>
    </div>
  );
}

type Phase = { kind: "form" } | { kind: "preview" } | { kind: "done"; talent: TalentDetailResponse; imageError?: string };

/**
 * 재능 등록(create) · 수정(edit) 공통 마법사
 * 5단계 입력 → 미리보기 → 서버 저장 성공 후에만 완료 화면
 * 이미지는 재능 저장 후 별도 업로드(PUT /talents/:id/image) — 업로드 성공 전에는 저장된 것으로 표시하지 않는다.
 */
export function TalentForm({ initial }: { initial?: TalentDetailResponse }) {
  const router = useRouter();
  const editing = !!initial;
  const now = useNow();
  const today = now === null ? undefined : new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

  const [form, setForm] = useState<TalentFormState>(() => (initial ? fromDetail(initial) : EMPTY_FORM));
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [blockedDraft, setBlockedDraft] = useState("");
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  // 이미지: 새로 고른 파일 / 기존 이미지 삭제 여부
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [removeExisting, setRemoveExisting] = useState(false);
  /** 저장 중 이미지 업로드 진행 (재능 저장 → 이미지 업로드·검사 → 연결) */
  const [imageUpload, setImageUpload] = useState<UploadState | null>(null);
  const previewUrl = useMemo(() => (imageFile ? URL.createObjectURL(imageFile) : null), [imageFile]);
  useEffect(() => () => void (previewUrl && URL.revokeObjectURL(previewUrl)), [previewUrl]);
  const existingImage = !removeExisting ? initial?.imageUrl : undefined;
  const shownImage = previewUrl ?? existingImage;

  const set = <K extends keyof TalentFormState>(key: K, value: TalentFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const goNext = () => {
    const errs = validateStep(step, form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (step < STEPS.length - 1) setStep(step + 1);
    else setPhase({ kind: "preview" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const pickImage = (file: File | undefined) => {
    if (!file) return;
    const err = checkImageFile(file);
    setImageError(err);
    if (!err) setImageFile(file);
  };

  const submit = async () => {
    // 모든 단계 재검증
    for (let i = 0; i < STEPS.length; i++) {
      const errs = validateStep(i, form);
      if (Object.keys(errs).length) {
        setErrors(errs);
        setStep(i);
        setPhase({ kind: "form" });
        return;
      }
    }
    setSubmitting(true);
    setServerError(null);
    try {
      let saved = initial ? await updateTalent(initial.id, toInput(form)) : await createTalent(toInput(form));
      let imgErr: string | undefined;
      try {
        if (imageFile) {
          const base: UploadState = { status: "preparing", progress: 0, error: null, retryable: false, previewUrl: null, fileName: imageFile.name };
          setImageUpload(base);
          saved = await uploadTalentImage(saved.id, imageFile, {
            onPhase: (status) => setImageUpload((u) => ({ ...(u ?? base), status })),
            onProgress: (r) => setImageUpload((u) => ({ ...(u ?? base), progress: Math.round(r * 100) })),
          });
        }
        else if (editing && removeExisting && initial?.imageUrl) saved = await removeTalentImage(saved.id);
      } catch (e) {
        imgErr = e instanceof ApiError ? e.message : "이미지를 저장하지 못했어요.";
      } finally {
        setImageUpload(null);
      }
      setPhase({ kind: "done", talent: saved, imageError: imgErr });
      window.scrollTo({ top: 0 });
    } catch (e) {
      setServerError(e instanceof ApiError ? e.message : "저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSubmitting(false);
    }
  };

  const deactivate = async () => {
    if (!initial) return;
    setSubmitting(true);
    try {
      await deactivateTalent(initial.id);
      toast.success("재능을 비활성화했어요. 기존 신청 내역은 그대로 남아 있어요.");
      router.replace("/my/talents");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "비활성화하지 못했어요.");
      setSubmitting(false);
      setConfirmDeactivate(false);
    }
  };

  /* ── 완료 화면 (서버 저장 성공 후에만) ── */
  if (phase.kind === "done") {
    const t = phase.talent;
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-xl border border-divider bg-surface px-6 py-12 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 size={32} />
        </span>
        <h1 className="text-page-title">{editing ? "재능을 수정했어요" : "재능이 등록되었어요"}</h1>
        <p className="text-fg-secondary">
          <strong>{t.title}</strong>
          <br />
          {t.hours}시간 · {t.requiredTimeCoin} Time Coin (서버 계산)
        </p>
        {phase.imageError ? (
          <FormAlert>대표 이미지는 저장되지 않았어요: {phase.imageError} 재능 수정에서 다시 올려 주세요.</FormAlert>
        ) : t.imageUrl ? (
          <p className="text-body-sm text-fg-muted">대표 이미지도 저장되었어요.</p>
        ) : null}
        <div className="mt-2 flex w-full flex-col gap-2 sm:flex-row">
          <Button href={`/talents/${t.id}`} fullWidth>
            재능 상세 보기
          </Button>
          <Button href="/my/talents" variant="outline" fullWidth>
            내 재능 관리
          </Button>
        </div>
      </div>
    );
  }

  /* ── 미리보기 ── */
  if (phase.kind === "preview") {
    const mode = MEETING_OPTIONS.find((m) => m.value === form.meetingType)!.mode;
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="text-page-title">{editing ? "수정 내용 미리보기" : "등록 전 미리보기"}</h1>
        <p className="mt-1 mb-6 text-body-sm text-fg-muted">다른 회원에게 이렇게 보여요. 아직 저장되지 않았어요.</p>
        <article className="flex flex-col gap-6 rounded-xl border border-divider bg-surface p-5 md:p-8">
          <TalentImage src={shownImage ?? undefined} category={form.category || "etc"} alt="대표 이미지 미리보기" className="bg-pastel! aspect-[16/9] w-full rounded-lg" iconClassName="size-14" />
          <div>
            <div className="flex flex-wrap gap-1.5">
              <Badge>{form.category ? categoryLabel(form.category) : "-"}</Badge>
              <Badge tone="info">{TRADE_MODE_LABEL[mode]}</Badge>
            </div>
            <h2 className="mt-3 text-h1">{form.title}</h2>
            <p className="mt-1 text-body-lg text-fg-secondary">{form.summary}</p>
            <p className="mt-2 text-body-sm text-fg-muted">
              {form.hours}시간 · {form.hours} Time Coin {form.meetingType !== "ONLINE" && `· ${form.location}`}
            </p>
          </div>
          <p className="whitespace-pre-line text-fg-secondary">{form.description}</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoBlock title="제공 내용" items={form.offerings} />
            <InfoBlock title="추천 대상" items={form.targets} />
            <InfoBlock title="준비물" items={form.materials} />
            <InfoBlock title="진행 방식" items={form.process} />
            <InfoBlock title="유의사항" items={form.notes} />
          </div>
          <div>
            <h3 className="mb-3 text-h4">예약 가능 일정 (KST)</h3>
            <ScheduleTable schedule={form.availability.map((r) => ({ day: r.dayOfWeek as 0, start: r.start, end: r.end }))} hours={form.hours} />
            {form.blockedDates.length > 0 && <p className="mt-2 text-body-sm text-fg-muted">예약 불가: {[...form.blockedDates].sort().map((d) => formatDateKey(d)).join(", ")}</p>}
          </div>
        </article>
        {serverError && (
          <div className="mt-4">
            <FormAlert>{serverError}</FormAlert>
          </div>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setPhase({ kind: "form" })} disabled={submitting}>
            이전으로 돌아가 수정
          </Button>
          <Button onClick={submit} loading={submitting}>
            {editing ? "수정 저장하기" : "재능 등록하기"}
          </Button>
        </div>
        {imageUpload && <UploadProgress state={imageUpload} className="mt-3 sm:ml-auto sm:max-w-xs" />}
        <p className="mt-3 text-right text-caption text-fg-muted">필요 코인은 저장할 때 서버가 다시 계산해요.</p>
      </div>
    );
  }

  /* ── 단계별 입력 ── */
  let body: ReactNode;
  if (step === 0) {
    body = (
      <>
        <StepTitle title="어떤 재능을 나눠 주실 건가요?" desc="목록에 보이는 제목과 한 줄 소개예요." />
        <div className="flex flex-col gap-5">
          <Input label="재능 제목" required value={form.title} maxLength={TALENT_LIMITS.title[1]} placeholder="예) 왕초보를 위한 프리미어 프로 영상 편집" error={errors.title} hint={`${form.title.length}/${TALENT_LIMITS.title[1]}`} onChange={(e) => set("title", e.target.value)} />
          <fieldset>
            <legend className="mb-2 text-label">
              카테고리 <span className="text-error">*</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <Chip key={c.id} selected={form.category === c.id} onClick={() => set("category", c.id)}>
                  {c.label}
                </Chip>
              ))}
            </div>
            {errors.category && <p className="mt-1.5 text-caption text-error">{errors.category}</p>}
          </fieldset>
          <Input label="한 줄 소개" required value={form.summary} maxLength={TALENT_LIMITS.summary[1]} placeholder="예) 브이로그 컷 편집부터 자막까지 2시간이면 충분해요" error={errors.summary} hint={`${form.summary.length}/${TALENT_LIMITS.summary[1]}`} onChange={(e) => set("summary", e.target.value)} />
        </div>
      </>
    );
  } else if (step === 1) {
    body = (
      <>
        <StepTitle title="자세히 소개해 주세요" desc="무엇을, 누구에게, 어떻게 알려줄 수 있는지 적어 주세요." />
        <div className="flex flex-col gap-5">
          <Textarea label="상세 설명" required rows={7} value={form.description} maxLength={TALENT_LIMITS.description[1]} showCount error={errors.description} placeholder="최소 20자 이상 입력해 주세요." onChange={(e) => set("description", e.target.value)} />
          <ListEditor label="제공 가능한 내용" required items={form.offerings} onChange={(v) => set("offerings", v)} placeholder="예) 컷 편집 단축키" error={errors.offerings} />
          <ListEditor label="추천 대상" items={form.targets} onChange={(v) => set("targets", v)} placeholder="예) 영상 편집이 처음인 분" />
          <ListEditor label="준비물" items={form.materials} onChange={(v) => set("materials", v)} placeholder="예) 프리미어 프로가 설치된 노트북" />
          <ListEditor label="진행 방식" items={form.process} onChange={(v) => set("process", v)} placeholder="예) 화면 공유로 함께 편집해요" />
          <ListEditor label="유의사항" items={form.notes} onChange={(v) => set("notes", v)} placeholder="예) 녹화는 미리 협의해 주세요" />
        </div>
      </>
    );
  } else if (step === 2) {
    body = (
      <>
        <StepTitle title="어떻게 진행하나요?" desc="1회 진행 시간에 따라 필요한 Time Coin 이 정해져요. (1시간 = 1 TC)" />
        <div className="flex flex-col gap-6">
          <fieldset>
            <legend className="mb-2 text-label">1회 진행 시간</legend>
            <div className="flex flex-wrap gap-2">
              {DURATION_HOURS.map((h) => (
                <Chip key={h} selected={form.hours === h} onClick={() => set("hours", h)}>
                  {h}시간
                </Chip>
              ))}
            </div>
            <p className="mt-2 rounded-md bg-gray-100 px-3 py-2 text-body-sm">
              필요 코인 <strong className="text-point-strong">{form.hours} TC</strong>
              <span className="text-fg-muted"> · 저장 시 서버가 진행 시간으로 계산해요 (직접 입력 불가)</span>
            </p>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-label">진행 방식</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {MEETING_OPTIONS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={form.meetingType === m.value}
                  onClick={() => set("meetingType", m.value)}
                  className={cx("flex flex-col items-start gap-1 rounded-md border p-3.5 text-left transition-colors", form.meetingType === m.value ? "border-navy bg-gray-50" : "border-border hover:border-navy")}
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    {m.value === "OFFLINE" ? <MapPin size={15} /> : <Monitor size={15} />}
                    {TRADE_MODE_LABEL[m.mode]}
                  </span>
                  <span className="text-caption text-fg-muted">{m.desc}</span>
                </button>
              ))}
            </div>
          </fieldset>
          {form.meetingType !== "ONLINE" && (
            <Input label="오프라인 진행 지역" required value={form.location} maxLength={TALENT_LIMITS.location} placeholder="예) 서울 마포구" error={errors.location} hint="정확한 장소는 수락 후 채팅으로 정해요. 동·구 단위까지만 적어 주세요." onChange={(e) => set("location", e.target.value)} />
          )}
        </div>
      </>
    );
  } else if (step === 3) {
    const addRow = () => set("availability", [...form.availability, { key: rowKey(), dayOfWeek: 6, start: "10:00", end: "13:00" }]);
    const updateRow = (key: string, patch: Partial<{ dayOfWeek: number; start: string; end: string }>) => {
      setForm((f) => ({ ...f, availability: f.availability.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
      setErrors((e) => ({ ...e, [`row-${key}`]: undefined, availability: undefined }));
    };
    const addBlocked = () => {
      if (!blockedDraft || form.blockedDates.includes(blockedDraft) || form.blockedDates.length >= TALENT_LIMITS.blockedDates) return;
      set("blockedDates", [...form.blockedDates, blockedDraft].sort());
      setBlockedDraft("");
    };
    const timeOptions = HALF_HOURS.map((t) => ({ value: t, label: t }));
    body = (
      <>
        <StepTitle title="언제 진행할 수 있나요?" desc={`요일별로 가능한 시간대를 알려 주세요. 신청자는 이 안에서 ${form.hours}시간짜리 일정을 30분 단위로 골라요. (한국 시간 기준)`} />
        <div className="flex flex-col gap-3">
          {form.availability.map((r) => (
            <div key={r.key} className="rounded-md border border-divider p-3">
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
                <Select aria-label="요일" size="sm" value={String(r.dayOfWeek)} onChange={(e) => updateRow(r.key, { dayOfWeek: Number(e.target.value) })} options={WEEKDAY_LABELS.map((d, i) => ({ value: String(i), label: `${d}요일` }))} />
                <Select aria-label="시작 시간" size="sm" value={r.start} onChange={(e) => updateRow(r.key, { start: e.target.value })} options={timeOptions.slice(0, -1)} />
                <Select aria-label="종료 시간" size="sm" value={r.end} onChange={(e) => updateRow(r.key, { end: e.target.value })} options={timeOptions.slice(1)} />
                <Button type="button" variant="ghost" size="sm" iconOnly aria-label="이 시간대 삭제" onClick={() => set("availability", form.availability.filter((x) => x.key !== r.key))}>
                  <Trash2 size={16} />
                </Button>
              </div>
              {errors[`row-${r.key}`] && <p className="mt-1.5 text-caption text-error">{errors[`row-${r.key}`]}</p>}
            </div>
          ))}
          {errors.availability && <p className="text-caption text-error">{errors.availability}</p>}
          <Button type="button" variant="outline" leftIcon={<Plus size={16} />} onClick={addRow} disabled={form.availability.length >= TALENT_LIMITS.availability}>
            시간대 추가
          </Button>
        </div>

        <div className="mt-8 border-t border-divider pt-6">
          <h3 className="flex items-center gap-1.5 text-h4">
            <CalendarX size={17} /> 예약 받지 않는 날짜 <span className="text-body-sm font-normal text-fg-muted">(선택)</span>
          </h3>
          <div className="mt-3 flex gap-2">
            <Input type="date" aria-label="예약 불가 날짜" value={blockedDraft} min={today} onChange={(e) => setBlockedDraft(e.target.value)} containerClassName="flex-1" />
            <Button type="button" variant="secondary" onClick={addBlocked} disabled={!blockedDraft}>
              추가
            </Button>
          </div>
          {form.blockedDates.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {form.blockedDates.map((d) => (
                <li key={d} className="inline-flex items-center gap-1 rounded-full bg-gray-100 py-1 pr-1 pl-3 text-body-sm">
                  {formatDateKey(d, true)}
                  <button type="button" aria-label={`${d} 삭제`} onClick={() => set("blockedDates", form.blockedDates.filter((x) => x !== d))} className="flex size-6 items-center justify-center rounded-full text-fg-muted hover:bg-gray-200">
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </>
    );
  } else {
    body = (
      <>
        <StepTitle title="대표 이미지를 올려 주세요" desc="선택 사항이에요. 없으면 카테고리 기본 이미지가 보여요. JPG·PNG·WEBP, 5MB 이하" />
        <div className="flex flex-col gap-3">
          <TalentImage src={shownImage ?? undefined} category={form.category || "etc"} alt="대표 이미지 미리보기" className="bg-pastel! aspect-[16/9] w-full rounded-lg border border-divider" iconClassName="size-14" />
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 font-semibold transition-colors hover:border-navy focus-within:focus-ring">
              <ImagePlus size={17} /> {shownImage ? "다른 이미지 선택" : "이미지 선택"}
              <input type="file" accept={IMAGE_POLICY.accept} className="sr-only" onChange={(e) => pickImage(e.target.files?.[0])} />
            </label>
            {imageFile && (
              <Button type="button" variant="ghost" onClick={() => setImageFile(null)}>
                선택 취소
              </Button>
            )}
            {!imageFile && existingImage && (
              <Button type="button" variant="ghost" onClick={() => setRemoveExisting(true)}>
                기존 이미지 삭제
              </Button>
            )}
          </div>
          {imageError && <p className="text-caption text-error">{imageError}</p>}
          <p className="text-caption text-fg-muted">
            {imageFile ? "지금은 미리보기만 보여요. 재능을 저장할 때 서버에 업로드돼요." : removeExisting ? "저장하면 기존 이미지가 삭제돼요." : "\u00a0"}
          </p>
        </div>
      </>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 text-page-title">{editing ? "재능 수정" : "재능 등록"}</h1>
      <StepIndicator steps={[...STEPS]} current={step} label={editing ? "재능 수정" : "재능 등록"} />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          goNext();
        }}
        className="rounded-xl border border-divider bg-surface p-5 md:p-8"
      >
        {body}
        <div className="mt-8 flex gap-2 border-t border-divider pt-5">
          {step > 0 && (
            <Button type="button" variant="secondary" onClick={() => setStep(step - 1)}>
              이전
            </Button>
          )}
          <Button type="submit" className="ml-auto">
            {step < STEPS.length - 1 ? "다음" : "미리보기"}
          </Button>
        </div>
      </form>

      {editing && (
        <div className="mt-8 flex flex-wrap items-center gap-3 rounded-lg border border-divider bg-surface p-4">
          <p className="mr-auto text-body-sm text-fg-muted">더 이상 신청을 받지 않으려면 재능을 비활성화하세요. 기존 신청 내역은 유지돼요.</p>
          <Button variant="danger" size="sm" onClick={() => setConfirmDeactivate(true)}>
            재능 비활성화
          </Button>
        </div>
      )}
      <ConfirmModal
        open={confirmDeactivate}
        onClose={() => setConfirmDeactivate(false)}
        onConfirm={deactivate}
        loading={submitting}
        danger
        title="재능을 비활성화할까요?"
        description="검색과 상세에서 숨겨지고 새 신청을 받지 않아요. 이미 받은 신청은 거래 관리에서 계속 처리할 수 있어요."
        confirmText="비활성화"
      />
    </div>
  );
}
