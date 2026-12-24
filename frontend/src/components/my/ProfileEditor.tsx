"use client";

import { useRef, useState } from "react";
import { Camera, Trash2, X } from "lucide-react";
import { Avatar, Button, Card, Chip, Input, Textarea, UploadProgress } from "@/components/common";
import { memberApi, type MeetingPreference, type Member, type ProfileInput } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { IMAGE_POLICY } from "@/lib/booking/policy";
import { useImageUpload } from "@/lib/useImageUpload";
import { CATEGORIES, type CategoryId } from "@/types";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";

const LIMITS = { headline: 100, about: 500, region: 50, skills: 10, skill: 30 } as const;
const NICKNAME = /^[가-힣a-zA-Z0-9_]{2,20}$/;
const PREFS: { value: MeetingPreference | null; label: string }[] = [
  { value: "ONLINE", label: "온라인" },
  { value: "OFFLINE", label: "오프라인" },
  { value: "BOTH", label: "둘 다 좋아요" },
  { value: null, label: "선택 안 함" },
];

const fromMember = (m: Member): ProfileInput => ({
  memberNickname: m.memberNickname,
  memberIntroduction: m.memberIntroduction ?? "",
  offerIntroduction: m.offerIntroduction ?? "",
  interests: m.interests,
  offerCategories: m.offerCategories,
  learnCategories: m.learnCategories ?? [],
  skills: m.skills,
  region: m.region ?? "",
  meetingPreference: m.meetingPreference ?? null,
});

/**
 * /my/profile — 프로필 관리 (STEP 10)
 * 저장은 서버(PATCH /members/me/profile) 응답이 성공일 때만 반영하고, 응답으로 받은 회원 정보로 화면(헤더·사이드바)을 갱신한다.
 */
export function ProfileEditor() {
  const member = useAuthStore((s) => s.member);
  if (!member) return null; // (service) 레이아웃이 로그인 확인 후에만 렌더
  return <ProfileForm key={member.id} member={member} />;
}

function ProfileForm({ member }: { member: Member }) {
  const setMember = useAuthStore((s) => s.setMember);
  const [form, setForm] = useState<ProfileInput>(() => fromMember(member));
  const [skillDraft, setSkillDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // 저장소 직접 업로드 → 서버 검사 → 프로필 연결 (진행률·취소·재시도는 useImageUpload)
  const up = useImageUpload("PROFILE", (file, opts) => memberApi.uploadProfileImage(file, opts));

  const set = <K extends keyof ProfileInput>(k: K, v: ProfileInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (k: "interests" | "offerCategories" | "learnCategories", id: CategoryId) =>
    setForm((f) => ({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] }));

  const nicknameError = !NICKNAME.test(form.memberNickname) ? "닉네임은 2~20자의 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있어요." : undefined;
  const dirty = JSON.stringify(form) !== JSON.stringify(fromMember(member));

  const addSkill = () => {
    const v = skillDraft.trim().replace(/^#/, "");
    if (!v) return;
    if (v.length > LIMITS.skill) return toast.error(`키워드는 ${LIMITS.skill}자 이내로 입력해 주세요.`);
    if (form.skills.includes(v)) return setSkillDraft("");
    if (form.skills.length >= LIMITS.skills) return toast.error(`키워드는 최대 ${LIMITS.skills}개까지 입력할 수 있어요.`);
    set("skills", [...form.skills, v]);
    setSkillDraft("");
  };

  const save = async () => {
    if (nicknameError || saving) return;
    setSaving(true);
    setServerError(null);
    try {
      const { data, message } = await memberApi.updateProfile(form);
      setMember(data);
      setForm(fromMember(data));
      toast.success(message);
    } catch (e) {
      setServerError(e instanceof ApiError ? e.message : "프로필을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  const applyUpload = (res: Awaited<ReturnType<typeof memberApi.uploadProfileImage>> | null) => {
    if (!res) return; // 실패·취소 — 안내는 UploadProgress 가 보여 준다
    setMember(res.data);
    toast.success(res.message);
    up.reset();
  };
  const upload = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (file) applyUpload(await up.start(file));
  };

  const removeImage = async () => {
    setImageBusy(true);
    try {
      const { data, message } = await memberApi.removeProfileImage();
      setMember(data);
      toast.success(message);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "이미지를 삭제하지 못했어요.");
    } finally {
      setImageBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div>
        <h1 className="text-page-title">프로필 관리</h1>
        <p className="mt-1 text-body-sm text-fg-muted">나를 소개하면 잘 맞는 메이트를 더 쉽게 만날 수 있어요.</p>
      </div>

      <Card>
        <h2 className="mb-4 text-h3">기본 정보</h2>
        <div className="mb-5 flex flex-wrap items-center gap-4">
          <Avatar name={member.memberNickname} src={up.state.previewUrl ?? member.memberProfile ?? undefined} size={88} />
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" leftIcon={<Camera size={15} />} loading={imageBusy || up.busy} onClick={() => fileRef.current?.click()}>
                이미지 변경
              </Button>
              {member.memberProfile && (
                <Button type="button" size="sm" variant="ghost" leftIcon={<Trash2 size={15} />} disabled={imageBusy || up.busy} onClick={() => void removeImage()}>
                  기본 이미지로
                </Button>
              )}
            </div>
            <p className="text-caption text-fg-muted">JPG · PNG · WEBP, 5MB 이하</p>
            <UploadProgress state={up.state} onCancel={up.cancel} onRetry={() => void up.retry().then(applyUpload)} className="max-w-xs" />
            <input ref={fileRef} type="file" accept={IMAGE_POLICY.accept} className="sr-only" aria-label="프로필 이미지 파일" onChange={(e) => void upload(e.target.files?.[0])} />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Input label="닉네임" required value={form.memberNickname} maxLength={20} error={nicknameError} onChange={(e) => set("memberNickname", e.target.value)} />
          <Input label="한 줄 소개" value={form.memberIntroduction} maxLength={LIMITS.headline} placeholder="예) 디자인으로 시간을 나눠요" onChange={(e) => set("memberIntroduction", e.target.value)} />
        </div>
        <Textarea
          className="mt-4"
          label="자기소개"
          rows={5}
          showCount
          maxLength={LIMITS.about}
          value={form.offerIntroduction}
          placeholder="어떤 재능을 나눌 수 있는지, 어떤 걸 배우고 싶은지 자유롭게 소개해 주세요."
          onChange={(e) => set("offerIntroduction", e.target.value)}
        />
      </Card>

      <Card>
        <h2 className="mb-1 text-h3">재능과 관심사</h2>
        <p className="mb-4 text-caption text-fg-muted">여러 개 고를 수 있어요.</p>
        <CategoryPicker label="관심 카테고리" value={form.interests} onToggle={(id) => toggle("interests", id)} />
        <CategoryPicker label="제공 가능한 재능" value={form.offerCategories} onToggle={(id) => toggle("offerCategories", id)} />
        <CategoryPicker label="배우고 싶은 재능" value={form.learnCategories} onToggle={(id) => toggle("learnCategories", id)} />

        <fieldset className="mt-1">
          <legend className="mb-2 text-label text-fg-secondary">
            나눌 수 있는 재능 키워드 <span className="text-fg-muted">({form.skills.length}/{LIMITS.skills})</span>
          </legend>
          {form.skills.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-1.5">
              {form.skills.map((s) => (
                <li key={s} className="inline-flex items-center gap-1 rounded-full bg-point-soft py-1 pr-1.5 pl-3 text-body-sm font-medium text-point-strong">
                  #{s}
                  <button type="button" aria-label={`${s} 삭제`} className="grid size-5 place-items-center rounded-full hover:bg-point/30" onClick={() => set("skills", form.skills.filter((x) => x !== s))}>
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input
              containerClassName="flex-1"
              aria-label="재능 키워드 입력"
              value={skillDraft}
              maxLength={LIMITS.skill}
              placeholder="예) 피그마 (Enter 로 추가)"
              onChange={(e) => setSkillDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addSkill();
                }
              }}
            />
            <Button type="button" variant="secondary" onClick={addSkill}>
              추가
            </Button>
          </div>
        </fieldset>
      </Card>

      <Card>
        <h2 className="mb-4 text-h3">활동 방식</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Input label="활동 지역" value={form.region} maxLength={LIMITS.region} placeholder="예) 서울 마포구" onChange={(e) => set("region", e.target.value)} />
          <fieldset>
            <legend className="mb-1.5 text-label text-fg-secondary">선호하는 진행 방식</legend>
            <div className="flex flex-wrap gap-2">
              {PREFS.map((p) => (
                <Chip key={p.label} selected={form.meetingPreference === p.value} onClick={() => set("meetingPreference", p.value)}>
                  {p.label}
                </Chip>
              ))}
            </div>
          </fieldset>
        </div>
      </Card>

      {serverError && (
        <p role="alert" className="rounded-md bg-error-soft px-4 py-3 text-body-sm text-error">
          {serverError}
        </p>
      )}
      <div className="sticky bottom-[calc(var(--mobile-nav-h)+12px)] z-10 flex justify-end gap-2 rounded-lg border border-divider bg-surface/95 p-3 backdrop-blur lg:bottom-4">
        <Button type="button" variant="ghost" disabled={!dirty || saving} onClick={() => setForm(fromMember(member))}>
          되돌리기
        </Button>
        <Button type="submit" loading={saving} disabled={!dirty || !!nicknameError}>
          저장하기
        </Button>
      </div>
    </form>
  );
}

function CategoryPicker({ label, value, onToggle }: { label: string; value: CategoryId[]; onToggle: (id: CategoryId) => void }) {
  return (
    <fieldset className="mb-4">
      <legend className="mb-2 text-label text-fg-secondary">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((c) => (
          <Chip key={c.id} selected={value.includes(c.id)} onClick={() => onToggle(c.id)}>
            {c.label}
          </Chip>
        ))}
      </div>
    </fieldset>
  );
}
