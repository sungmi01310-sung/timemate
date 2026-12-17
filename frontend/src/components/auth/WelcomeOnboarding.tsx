"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button, Chip, Input, Spinner, Textarea } from "@/components/common";
import { memberApi, type Member } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { CATEGORIES, type CategoryId } from "@/types";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { AuthHeading, FormAlert } from "./AuthUI";

const MAX_SKILLS = 10;

/**
 * 신규 회원 온보딩 — 관심 재능 / 내가 제공할 수 있는 재능
 * PATCH /api/members/me/onboarding 으로 MySQL(tbl_member_category, tbl_member_skill)에 저장한다.
 * 실제 "재능 등록(거래 가능한 재능 게시)"과는 다른, 프로필 수준의 정보다.
 */
export function WelcomeOnboarding() {
  const router = useRouter();
  const status = useAuthStore((s) => s.status);
  const member = useAuthStore((s) => s.member);

  useEffect(() => {
    if (status === "guest") router.replace("/login?next=/welcome");
  }, [status, router]);

  if (status !== "authenticated" || !member) {
    return (
      <div className="flex justify-center py-16 text-fg-muted">
        <Spinner size={28} label="로그인 상태를 확인하고 있어요" />
      </div>
    );
  }
  return <OnboardingForm member={member} />;
}

function OnboardingForm({ member }: { member: Member }) {
  const router = useRouter();
  const setMember = useAuthStore((s) => s.setMember);
  const [interests, setInterests] = useState<CategoryId[]>(member.interests);
  const [offers, setOffers] = useState<CategoryId[]>(member.offerCategories);
  const [skills, setSkills] = useState<string[]>(member.skills);
  const [skillInput, setSkillInput] = useState("");
  const [intro, setIntro] = useState(member.offerIntroduction ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);

  const toggle = (list: CategoryId[], set: (v: CategoryId[]) => void, id: CategoryId) =>
    set(list.includes(id) ? list.filter((c) => c !== id) : [...list, id]);

  const addSkill = () => {
    const value = skillInput.trim();
    if (!value) return;
    if (value.length > 30) return setError("재능 키워드는 30자 이내로 입력해 주세요.");
    if (skills.length >= MAX_SKILLS) return setError(`재능 키워드는 최대 ${MAX_SKILLS}개까지 입력할 수 있어요.`);
    if (!skills.includes(value)) setSkills([...skills, value]);
    setSkillInput("");
    setError("");
  };

  const onSkillKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      addSkill();
    }
  };

  const save = async () => {
    if (lock.current) return;
    if (interests.length === 0) return setError("관심 있는 재능을 하나 이상 선택해 주세요.");
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      const { data } = await memberApi.saveOnboarding({ interests, offerCategories: offers, skills, offerIntroduction: intro.trim() });
      setMember(data);
      toast.success("관심 재능이 저장되었어요!");
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "저장 중 문제가 발생했습니다.");
      lock.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <AuthHeading
        eyebrow={`${member.memberNickname}님을 위한 맞춤 설정`}
        title="어떤 재능에 관심이 있나요?"
        description="선택한 관심사는 프로필에 저장돼요. 언제든 다시 바꿀 수 있어요."
      />

      {error && <FormAlert>{error}</FormAlert>}

      <section aria-labelledby="interest-title" className="-mt-4 flex flex-col gap-3">
        <h2 id="interest-title" className="text-h4">
          관심 있는 재능 <span className="text-caption font-normal text-fg-muted">복수 선택</span>
        </h2>
        <CategoryChips selected={interests} onToggle={(id) => toggle(interests, setInterests, id)} />
      </section>

      <section aria-labelledby="offer-title" className="flex flex-col gap-4 border-t border-divider pt-8">
        <div>
          <h2 id="offer-title" className="text-h4">
            내가 제공할 수 있는 재능 <span className="text-caption font-normal text-fg-muted">선택</span>
          </h2>
          <p className="mt-1 text-body-sm text-fg-muted">실제 재능 등록은 “재능 등록” 메뉴에서 따로 할 수 있어요. 여기서는 프로필에만 표시돼요.</p>
        </div>
        <CategoryChips selected={offers} onToggle={(id) => toggle(offers, setOffers, id)} />

        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <Input
              containerClassName="flex-1"
              label="제공 가능한 재능"
              placeholder="예: 피그마, 기타 코드 반주"
              maxLength={30}
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              onKeyDown={onSkillKey}
            />
            <Button type="button" variant="outline" className="h-12" leftIcon={<Plus size={16} />} onClick={addSkill} disabled={!skillInput.trim()}>
              추가
            </Button>
          </div>
          {skills.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="추가한 재능">
              {skills.map((s) => (
                <li key={s} className="inline-flex h-9 items-center gap-1 rounded-full bg-secondary-soft pr-1 pl-3.5 text-body-sm font-semibold text-secondary">
                  {s}
                  <button
                    type="button"
                    aria-label={`${s} 삭제`}
                    onClick={() => setSkills(skills.filter((x) => x !== s))}
                    className="flex size-7 items-center justify-center rounded-full hover:bg-white"
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Textarea
          label="간단한 소개"
          placeholder="어떤 방식으로 재능을 나눌 수 있는지 알려 주세요."
          maxLength={300}
          showCount
          value={intro}
          onChange={(e) => setIntro(e.target.value)}
        />
      </section>

      <div className="flex flex-col gap-3">
        <Button variant="accent" size="lg" fullWidth loading={saving} disabled={saving} onClick={() => void save()}>
          설정 완료
        </Button>
        <Button href="/" variant="ghost" size="lg" fullWidth>
          나중에 설정하기
        </Button>
      </div>
    </div>
  );
}

function CategoryChips({ selected, onToggle }: { selected: CategoryId[]; onToggle: (id: CategoryId) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {CATEGORIES.map((c) => (
        <Chip key={c.id} type="button" selected={selected.includes(c.id)} onClick={() => onToggle(c.id)} className="h-11 justify-center">
          {c.label}
        </Chip>
      ))}
    </div>
  );
}
