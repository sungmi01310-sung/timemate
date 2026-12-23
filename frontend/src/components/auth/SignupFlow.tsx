"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Mail } from "lucide-react";
import { Avatar, Badge, Button, Input, PasswordInput, Textarea } from "@/components/common";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { validateEmail, validateNickname, validatePassword, validatePasswordConfirm } from "@/lib/auth/policy";
import { cx } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import { AuthHeading, CheckboxRow, FormAlert, PasswordChecklist, useRedirectIfAuthenticated } from "./AuthUI";
import { SocialButtons } from "./SocialButtons";

const STEPS = ["이메일·비밀번호", "프로필", "약관 동의", "가입 완료"];

type Availability = "idle" | "checking" | "available" | "taken";

interface FormState {
  email: string;
  password: string;
  passwordConfirm: string;
  name: string;
  nickname: string;
  introduction: string;
  agreeTerms: boolean;
  agreePrivacy: boolean;
  agreeMarketing: boolean;
}

const INITIAL: FormState = {
  email: "",
  password: "",
  passwordConfirm: "",
  name: "",
  nickname: "",
  introduction: "",
  agreeTerms: false,
  agreePrivacy: false,
  agreeMarketing: false,
};

/**
 * 회원가입 (단계별 입력)
 * 01 계정 정보 → 02 기본 프로필 → 03 약관 동의 → [POST /auth/register] → 04 가입 완료
 * 가입 API 가 성공한 뒤에만 완료 화면을 보여주고, 이어서 자동 로그인한다(온보딩 진행을 위해).
 */
export function SignupFlow() {
  useRedirectIfAuthenticated();
  const setMember = useAuthStore((s) => s.setMember);

  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormState>(INITIAL);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [emailStatus, setEmailStatus] = useState<Availability>("idle");
  const [nicknameStatus, setNicknameStatus] = useState<Availability>("idle");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [registeredNickname, setRegisteredNickname] = useState("");

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    if (key === "email") setEmailStatus("idle");
    if (key === "nickname") setNicknameStatus("idle");
  };

  /** 중복 확인 (이메일/닉네임 공통) */
  const checkAvailability = async (kind: "email" | "nickname"): Promise<boolean> => {
    const value = kind === "email" ? form.email.trim().toLowerCase() : form.nickname.trim();
    const formatError = kind === "email" ? validateEmail(value) : validateNickname(value);
    if (formatError) {
      setErrors((e) => ({ ...e, [kind]: formatError }));
      return false;
    }
    const setStatus = kind === "email" ? setEmailStatus : setNicknameStatus;
    setStatus("checking");
    try {
      const { data } = kind === "email" ? await authApi.checkEmail(value) : await authApi.checkNickname(value);
      setStatus(data.available ? "available" : "taken");
      if (!data.available) setErrors((e) => ({ ...e, [kind]: kind === "email" ? "이미 가입된 이메일입니다." : "이미 사용 중인 닉네임입니다." }));
      return data.available;
    } catch (error) {
      setStatus("idle");
      setErrors((e) => ({ ...e, [kind]: error instanceof ApiError ? error.message : "확인 중 문제가 발생했습니다." }));
      return false;
    }
  };

  const goAccountNext = async (e: FormEvent) => {
    e.preventDefault();
    const next = {
      email: validateEmail(form.email),
      password: validatePassword(form.password),
      passwordConfirm: validatePasswordConfirm(form.password, form.passwordConfirm),
    };
    setErrors(next);
    if (next.email || next.password || next.passwordConfirm) return;
    if (emailStatus !== "available" && !(await checkAvailability("email"))) return;
    setStep(1);
  };

  const goProfileNext = async (e: FormEvent) => {
    e.preventDefault();
    const next = {
      name: form.name.trim() ? (form.name.trim().length > 50 ? "이름은 50자 이내로 입력해 주세요." : "") : "이름을 입력해 주세요.",
      nickname: validateNickname(form.nickname),
    };
    setErrors(next);
    if (next.name || next.nickname) return;
    if (nicknameStatus !== "available" && !(await checkAvailability("nickname"))) return;
    setStep(2);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitLock.current) return;
    if (!form.agreeTerms || !form.agreePrivacy) {
      setFormError("필수 약관에 모두 동의해 주세요.");
      return;
    }
    submitLock.current = true;
    setSubmitting(true);
    setFormError("");
    const email = form.email.trim().toLowerCase();
    try {
      const { data } = await authApi.register({
        memberEmail: email,
        memberPassword: form.password,
        memberPasswordConfirm: form.passwordConfirm,
        memberName: form.name.trim(),
        memberNickname: form.nickname.trim(),
        memberIntroduction: form.introduction.trim() || undefined,
        agreeTerms: form.agreeTerms,
        agreePrivacy: form.agreePrivacy,
        agreeMarketing: form.agreeMarketing,
      });
      setRegisteredNickname(data.memberNickname);
      // 가입 성공 후 자동 로그인 (로그인 상태 유지 X → 브라우저 세션)
      try {
        const login = await authApi.login(email, form.password, false);
        setMember(login.data);
      } catch {
        /* 자동 로그인 실패해도 가입은 완료 — 완료 화면에서 로그인 안내 */
      }
      setForm((f) => ({ ...f, password: "", passwordConfirm: "" })); // 메모리에서 비밀번호 제거
      setStep(3);
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "회원가입 중 문제가 발생했습니다.";
      if (error instanceof ApiError && error.status === 409) {
        if (message.includes("닉네임")) {
          setNicknameStatus("taken");
          setErrors({ nickname: message });
          setStep(1);
        } else {
          setEmailStatus("taken");
          setErrors({ email: message });
          setStep(0);
        }
      } else {
        setFormError(message);
      }
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  if (step === 3) return <SignupComplete nickname={registeredNickname} />;

  const back = (
    <button
      type="button"
      onClick={() => setStep((s) => s - 1)}
      className="mb-4 -ml-2 inline-flex min-h-11 items-center gap-1 rounded-sm px-2 text-body-sm font-semibold text-fg-muted hover:text-fg"
    >
      <ArrowLeft size={16} aria-hidden /> 이전 단계
    </button>
  );

  return (
    <>
      <SignupSteps current={step} />

      {step === 0 && (
        <form noValidate onSubmit={goAccountNext} className="flex flex-col gap-5">
          <AuthHeading title="계정 정보를 입력해 주세요" description="로그인에 사용할 이메일과 비밀번호예요." />
          <div className="flex items-end gap-2">
            <Input
              containerClassName="flex-1"
              label="이메일"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="example@timemate.kr"
              leftIcon={<Mail size={18} aria-hidden />}
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              error={errors.email}
              success={emailStatus === "available" ? "사용할 수 있는 이메일이에요." : undefined}
              required
              autoFocus
            />
            <Button
              type="button"
              variant="outline"
              className={cx("h-12", errors.email || emailStatus === "available" ? "mb-[26px]" : undefined)}
              loading={emailStatus === "checking"}
              onClick={() => void checkAvailability("email")}
            >
              중복 확인
            </Button>
          </div>
          <div className="flex flex-col gap-2.5">
            <PasswordInput
              label="비밀번호"
              autoComplete="new-password"
              placeholder="영문, 숫자 포함 8자 이상"
              value={form.password}
              onChange={(e) => update("password", e.target.value)}
              error={errors.password}
              required
            />
            <PasswordChecklist password={form.password} />
          </div>
          <PasswordInput
            label="비밀번호 확인"
            autoComplete="new-password"
            placeholder="비밀번호를 한 번 더 입력해 주세요"
            value={form.passwordConfirm}
            onChange={(e) => update("passwordConfirm", e.target.value)}
            error={errors.passwordConfirm}
            success={form.passwordConfirm && form.password === form.passwordConfirm ? "비밀번호가 일치해요." : undefined}
            required
          />
          <Button type="submit" size="lg" fullWidth className="mt-2" loading={emailStatus === "checking"}>
            다음
          </Button>
          <p className="text-center text-body-sm text-fg-muted">
            이미 계정이 있으신가요?{" "}
            <Link href="/login" className="font-bold text-fg underline-offset-4 hover:underline">
              로그인
            </Link>
          </p>
        </form>
      )}

      {step === 0 && <SocialButtons title="간편 가입" />}

      {step === 1 && (
        <form noValidate onSubmit={goProfileNext} className="flex flex-col gap-5">
          {back}
          <AuthHeading title="기본 프로필을 만들어 주세요" description="다른 메이트에게 보여지는 정보예요." />

          <div className="flex items-center gap-4 rounded-md bg-gray-100 p-4">
            <Avatar name={form.nickname.trim() || "T"} size={56} />
            <div className="min-w-0">
              <p className="font-semibold">기본 아바타</p>
              <p className="text-caption text-fg-muted">닉네임 첫 글자로 만들어져요. 프로필 사진 업로드는 추후 지원 예정이에요.</p>
            </div>
          </div>

          <Input label="이름" autoComplete="name" placeholder="실명을 입력해 주세요" maxLength={50} value={form.name} onChange={(e) => update("name", e.target.value)} error={errors.name} required autoFocus />
          <div className="flex items-end gap-2">
            <Input
              containerClassName="flex-1"
              label="닉네임"
              autoComplete="nickname"
              placeholder="2~20자 (한글, 영문, 숫자, _)"
              maxLength={20}
              value={form.nickname}
              onChange={(e) => update("nickname", e.target.value)}
              error={errors.nickname}
              success={nicknameStatus === "available" ? "사용할 수 있는 닉네임이에요." : undefined}
              required
            />
            <Button
              type="button"
              variant="outline"
              className={cx("h-12", errors.nickname || nicknameStatus === "available" ? "mb-[26px]" : undefined)}
              loading={nicknameStatus === "checking"}
              onClick={() => void checkAvailability("nickname")}
            >
              중복 확인
            </Button>
          </div>
          <Textarea
            label="간단한 자기소개 (선택)"
            placeholder="어떤 재능을 나누고, 배우고 싶은지 소개해 주세요."
            maxLength={200}
            showCount
            value={form.introduction}
            onChange={(e) => update("introduction", e.target.value)}
          />
          <Button type="submit" size="lg" fullWidth className="mt-2" loading={nicknameStatus === "checking"}>
            다음
          </Button>
        </form>
      )}

      {step === 2 && (
        <form noValidate onSubmit={submit} className="flex flex-col gap-5">
          {back}
          <AuthHeading title="약관에 동의해 주세요" description="TIMEMATE 이용을 위해 필수 항목 동의가 필요해요." />
          {formError && <FormAlert>{formError}</FormAlert>}
          <TermsAgreement
            value={form}
            onChange={(patch) => {
              setForm((f) => ({ ...f, ...patch }));
              setFormError("");
            }}
          />
          <Button
            type="submit"
            variant="accent"
            size="lg"
            fullWidth
            className="mt-2"
            loading={submitting}
            disabled={submitting || !form.agreeTerms || !form.agreePrivacy}
          >
            {submitting ? "가입하는 중..." : "동의하고 가입하기"}
          </Button>
        </form>
      )}
    </>
  );
}

/* ── STEP 03. 약관 동의 ─────────────────────────── */

const TERMS: { key: "agreeTerms" | "agreePrivacy" | "agreeMarketing"; label: string; required: boolean; body: ReactNode }[] = [
  {
    key: "agreeTerms",
    label: "서비스 이용약관 동의",
    required: true,
    body: "TIMEMATE는 회원 간 시간을 기준으로 재능을 교환하는 플랫폼입니다. 회원은 정확한 정보를 제공하고, 타인의 권리를 침해하지 않으며, 약속한 재능 교환을 성실히 이행해야 합니다. 1시간의 재능 제공은 1 Time Coin으로 환산됩니다.",
  },
  {
    key: "agreePrivacy",
    label: "개인정보 수집 및 이용 동의",
    required: true,
    body: "수집 항목: 이메일, 비밀번호(암호화 저장), 이름, 닉네임, 자기소개(선택). 이용 목적: 회원 식별, 로그인, 서비스 제공 및 고객 문의 대응. 보유 기간: 회원 탈퇴 시까지 (관계 법령에 따른 보관 의무가 있는 경우 해당 기간).",
  },
  {
    key: "agreeMarketing",
    label: "마케팅 정보 수신 동의",
    required: false,
    body: "새로운 재능, 이벤트, 혜택 소식을 이메일로 받아볼 수 있습니다. 동의하지 않아도 서비스 이용에 제한이 없으며, 언제든 설정에서 철회할 수 있습니다.",
  },
];

type Agreements = Pick<FormState, "agreeTerms" | "agreePrivacy" | "agreeMarketing">;

/** 약관 동의 — 이메일 가입과 소셜 가입(STEP 13)이 함께 쓴다. 소셜 가입은 수집 항목 문구만 바꾼다 */
export function TermsAgreement({
  value,
  onChange,
  privacyBody,
}: {
  value: Agreements;
  onChange: (patch: Partial<Agreements>) => void;
  privacyBody?: ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const all = value.agreeTerms && value.agreePrivacy && value.agreeMarketing;

  return (
    <div className="flex flex-col">
      <div className="rounded-md bg-gray-100 px-4 py-1.5">
        <CheckboxRow id="agree-all" strong checked={all} onChange={(c) => onChange({ agreeTerms: c, agreePrivacy: c, agreeMarketing: c })}>
          전체 동의 (선택 항목 포함)
        </CheckboxRow>
      </div>

      <ul className="mt-2 flex flex-col px-4">
        {TERMS.map((t) => (
          <li key={t.key} className="border-b border-divider last:border-0">
            <CheckboxRow
              id={t.key}
              checked={value[t.key]}
              onChange={(c) => onChange({ [t.key]: c })}
              trailing={
                <button
                  type="button"
                  aria-expanded={open === t.key}
                  aria-controls={`${t.key}-body`}
                  aria-label={`${t.label} 내용 보기`}
                  onClick={() => setOpen((o) => (o === t.key ? null : t.key))}
                  className="flex size-10 items-center justify-center rounded-full text-fg-muted hover:bg-gray-100 hover:text-fg"
                >
                  <ChevronDown size={18} className={cx("transition-transform", open === t.key && "rotate-180")} />
                </button>
              }
            >
              <span className={t.required ? "font-semibold text-point-strong" : "text-fg-muted"}>[{t.required ? "필수" : "선택"}]</span> {t.label}
            </CheckboxRow>
            {open === t.key && (
              <div id={`${t.key}-body`} className="mb-3 rounded-md bg-gray-100 p-3.5 text-body-sm text-fg-secondary">
                <Badge tone="warning" className="mb-2">
                  임시 문구 · 운영용 약관 확정 전
                </Badge>
                <p>{t.key === "agreePrivacy" && privacyBody ? privacyBody : t.body}</p>
              </div>
            )}
          </li>
        ))}
      </ul>

      <p className="mt-3 px-1 text-caption text-fg-muted">
        ⚠️ 현재 약관은 개발 단계의 <b>임시 문구</b>입니다. 정식 서비스 전 법률 검토를 거쳐 확정되며, 확정 시 다시 동의를 받을 수 있어요.
      </p>
    </div>
  );
}

/* ── STEP 04. 가입 완료 ─────────────────────────── */

function SignupComplete({ nickname }: { nickname: string }) {
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  return (
    <div className="flex flex-col items-center text-center">
      <SignupSteps current={3} />
      <span className="relative mt-6 mb-8 flex size-24 items-center justify-center rounded-full bg-[linear-gradient(140deg,#60b8f2,#3867ed)] text-white intro">
        <span aria-hidden className="absolute inset-[-10px] rounded-full border border-point/20" />
        <span aria-hidden className="absolute inset-[-22px] rounded-full border border-point/10" />
        <Check size={44} strokeWidth={2.5} aria-hidden />
      </span>
      <p className="mb-3 text-body-sm font-bold text-point">{nickname}님, 가입을 환영해요</p>
      <h1 className="text-[clamp(1.75rem,2.6vw,2.25rem)] leading-[1.25] font-bold tracking-[-0.035em] break-keep">새로운 가능성을 만날 준비가 되었어요</h1>
      <p className="mt-3 text-body-md text-fg-muted break-keep">TIMEMATE에서 당신의 재능을 나누고 새로운 배움을 시작해 보세요.</p>

      <p className="mt-6 w-full rounded-md bg-sky-tint px-4 py-3 text-body-sm text-fg-secondary break-keep">다음 단계에서 <strong className="text-fg">관심 분야</strong>와 <strong className="text-fg">내가 나눌 수 있는 재능</strong>을 골라 두면 맞는 재능을 먼저 보여 드려요.</p>

      <div className="mt-8 flex w-full flex-col gap-3">
        {loggedIn ? (
          <>
            <Button href="/welcome" variant="accent" size="lg" fullWidth>
              관심 재능 설정하기
            </Button>
            <Button href="/" size="lg" fullWidth>
              TIMEMATE 시작하기
            </Button>
          </>
        ) : (
          <>
            <Button href="/login?next=/welcome" variant="accent" size="lg" fullWidth>
              로그인하고 관심 재능 설정하기
            </Button>
            <Button href="/" variant="outline" size="lg" fullWidth>
              TIMEMATE 시작하기
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * 회원가입 진행 표시 — 가는 선 위의 번호 (완료한 단계는 체크).
 * 관심 분야·보유 재능은 가입 직후 /welcome 에서 이어서 입력한다 (완료 화면에서 안내).
 */
function SignupSteps({ current }: { current: number }) {
  return (
    <ol className="mb-10 grid w-full grid-cols-4 gap-2" aria-label={`회원가입 ${STEPS.length}단계 중 ${current + 1}단계`}>
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex min-w-0 flex-col gap-2.5 text-left" aria-current={active ? "step" : undefined}>
            <span className="relative h-0.5 overflow-hidden rounded-full bg-gray-200">
              <span className={cx("absolute inset-0 origin-left bg-point transition-transform duration-500", done || active ? "scale-x-100" : "scale-x-0")} />
            </span>
            <span className={cx("flex items-center gap-1.5 text-caption font-semibold", active ? "text-fg" : done ? "text-point" : "text-fg-disabled")}>
              <span className="tabular-nums">{done ? <Check size={13} strokeWidth={3} aria-hidden /> : String(i + 1).padStart(2, "0")}</span>
              <span className="hidden truncate sm:inline">{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
