"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Link2, UserPlus } from "lucide-react";
import { Button, Input } from "@/components/common";
import { Skeleton } from "@/components/common/Skeleton";
import { SOCIAL_LABEL, socialApi, type SocialPending } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { validateNickname } from "@/lib/auth/policy";
import { formatTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { AuthHeading, FormAlert } from "./AuthUI";
import { ProviderLogo } from "./SocialButtons";
import { TermsAgreement } from "./SignupFlow";

const SOCIAL_PRIVACY =
  "수집 항목: 소셜 서비스 회원 식별값, 공급자가 인증한 이메일(제공·동의한 경우), 닉네임. 소셜 서비스의 Access Token 등 외부 토큰은 로그인 확인에만 쓰고 저장하지 않습니다. 이용 목적: 회원 식별, 로그인, 서비스 제공 및 고객 문의 대응. 보유 기간: 회원 탈퇴 시까지 (관계 법령에 따른 보관 의무가 있는 경우 해당 기간).";

/**
 * 소셜 신규 가입 (/signup/social, STEP 13)
 * 공급자 인증은 이미 백엔드에서 끝났고, 가입 대기 정보는 서버(Redis)에 15분 동안만 있다.
 * 브라우저는 HttpOnly 쿠키로 티켓을 들고 있을 뿐 값을 읽지 못한다.
 * - 같은 이메일의 기존 계정이 있으면 자동으로 합치지 않는다 → "기존 계정 로그인 후 연결" 또는 "이메일 없이 새 계정"
 * - 가입 API 가 성공한 뒤에만 로그인 상태로 바꾸고 온보딩(/welcome)으로 보낸다.
 */
export function SocialSignup() {
  const res = useAsync(() => socialApi.pending().then((r) => r.data), []);
  const status = useAuthStore((s) => s.status);
  const [expired, setExpired] = useState(false);

  if (res.loading || status === "loading")
    return (
      <div aria-busy className="flex flex-col gap-4">
        <span className="sr-only">가입 정보를 확인하는 중</span>
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="mt-6 h-12 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );

  // 400 = 가입 대기 정보 없음·만료 (티켓 쿠키가 없거나 15분이 지남)
  if (expired || (res.error instanceof ApiError && res.error.status === 400)) return <Expired />;
  if (res.error || !res.data)
    return (
      <>
        <AuthHeading title="가입 정보를 불러오지 못했어요" description="서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." />
        <Button size="lg" fullWidth onClick={res.reload}>
          다시 시도
        </Button>
      </>
    );

  return status === "authenticated" ? (
    <LinkToCurrent pending={res.data} onExpired={() => setExpired(true)} />
  ) : (
    <NewAccount pending={res.data} onExpired={() => setExpired(true)} />
  );
}

function Expired() {
  return (
    <>
      <AuthHeading
        title="가입 시간이 지났어요"
        description="소셜 가입 정보는 15분 동안만 보관해요. 처음부터 다시 시도해 주세요. 지금까지 계정은 만들어지지 않았어요."
      />
      <Button href="/login" size="lg" fullWidth>
        로그인 화면으로
      </Button>
    </>
  );
}

function useCancel() {
  const router = useRouter();
  const [cancelling, setCancelling] = useState(false);
  const cancel = async () => {
    setCancelling(true);
    try {
      await socialApi.cancelPending();
    } catch {
      // 지우지 못해도 15분 뒤 서버에서 자동으로 사라진다
    }
    router.replace("/login");
  };
  return { cancel, cancelling };
}

function ProviderBadge({ pending }: { pending: SocialPending }) {
  return (
    <p className="mb-6 flex items-center gap-2 rounded-md bg-gray-100 px-4 py-3 text-body-sm text-fg-secondary">
      <ProviderLogo provider={pending.provider} />
      <span>
        <b className="text-fg">{SOCIAL_LABEL[pending.provider]}</b> 인증을 마쳤어요 · {formatTime(pending.expiresAt)}까지 진행해 주세요
      </span>
    </p>
  );
}

/** 이미 로그인한 상태 — 가입 대기 중인 소셜 계정을 지금 계정에 연결 (같은 이메일 기존 계정으로 로그인하고 돌아온 경우) */
function LinkToCurrent({ pending, onExpired }: { pending: SocialPending; onExpired: () => void }) {
  const router = useRouter();
  const nickname = useAuthStore((s) => s.member?.memberNickname);
  const { cancel, cancelling } = useCancel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = SOCIAL_LABEL[pending.provider];

  const link = async () => {
    setBusy(true);
    setError("");
    try {
      await socialApi.linkPending();
      toast.success(`${label} 계정을 연결했어요. 다음부터 ${label}로 로그인할 수 있어요.`);
      router.replace("/my/settings");
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) return onExpired();
      setError(e instanceof ApiError ? e.message : "연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
      setBusy(false);
    }
  };

  return (
    <>
      <AuthHeading eyebrow="계정 연결" title={`${label} 계정을 연결할까요?`} description={`지금 로그인한 ${nickname ?? "내"} 계정에 ${label} 로그인을 추가해요. 코인·거래·채팅 기록은 그대로 유지돼요.`} />
      <ProviderBadge pending={pending} />
      {error && (
        <div className="mb-4">
          <FormAlert>{error}</FormAlert>
        </div>
      )}
      <div className="flex flex-col gap-3">
        <Button variant="accent" size="lg" fullWidth loading={busy} disabled={busy || cancelling} leftIcon={<Link2 size={18} />} onClick={link}>
          {nickname ?? "내"} 계정에 연결하기
        </Button>
        <Button variant="outline" size="lg" fullWidth loading={cancelling} disabled={busy || cancelling} onClick={cancel}>
          연결하지 않고 취소
        </Button>
      </div>
    </>
  );
}

function NewAccount({ pending, onExpired }: { pending: SocialPending; onExpired: () => void }) {
  const router = useRouter();
  const setMember = useAuthStore((s) => s.setMember);
  const { cancel, cancelling } = useCancel();
  const label = SOCIAL_LABEL[pending.provider];

  /** 같은 이메일 계정이 있을 때는 먼저 어떻게 할지 고른다 */
  const [choseNew, setChoseNew] = useState(!pending.emailConflict);
  const [nickname, setNickname] = useState(pending.suggestedNickname);
  const [nicknameError, setNicknameError] = useState("");
  const [agree, setAgree] = useState({ agreeTerms: false, agreePrivacy: false, agreeMarketing: false });
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);

  if (!choseNew)
    return (
      <>
        <AuthHeading eyebrow="이미 가입된 이메일" title="같은 이메일로 가입한 계정이 있어요" description={`${label} 이메일(${pending.maskedEmail ?? "가림"})로 가입된 TIMEMATE 계정이 있어요. 본인 확인 없이 계정을 합치지 않아요. 어떻게 할까요?`} />
        <ProviderBadge pending={pending} />
        <div className="flex flex-col gap-3">
          <Button href="/login?next=/signup/social" variant="accent" size="lg" fullWidth leftIcon={<Link2 size={18} />}>
            기존 계정으로 로그인하고 연결하기
          </Button>
          <Button variant="outline" size="lg" fullWidth leftIcon={<UserPlus size={18} />} onClick={() => setChoseNew(true)}>
            이메일 없이 새 계정 만들기
          </Button>
          <button type="button" onClick={cancel} disabled={cancelling} className="mt-1 py-2 text-body-sm font-semibold text-fg-muted hover:text-fg">
            가입 취소
          </button>
        </div>
      </>
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    const nErr = validateNickname(nickname);
    setNicknameError(nErr);
    setFormError("");
    if (nErr) return;
    if (!agree.agreeTerms || !agree.agreePrivacy) return setFormError("필수 약관에 동의해 주세요.");

    lock.current = true;
    setSubmitting(true);
    try {
      const { data } = await socialApi.signup({ memberNickname: nickname.trim(), ...agree });
      setMember(data);
      toast.success(`${data.memberNickname}님, 가입을 환영해요!`);
      router.replace("/welcome");
    } catch (err) {
      lock.current = false;
      setSubmitting(false);
      if (err instanceof ApiError && err.status === 400 && /만료|가입 정보|다시 시도/.test(err.message)) return onExpired();
      if (err instanceof ApiError && err.status === 409 && err.message.includes("닉네임")) return setNicknameError(err.message);
      setFormError(err instanceof ApiError ? err.message : "가입 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.");
    }
  };

  const emailNote = pending.emailConflict
    ? "같은 이메일의 계정이 이미 있어 이메일 없이 가입돼요. 로그인은 연결한 소셜 계정으로 해요."
    : pending.maskedEmail
      ? `${label}에서 인증된 이메일(${pending.maskedEmail})로 가입돼요.`
      : `${label}에서 인증된 이메일을 받지 않아 이메일 없이 가입돼요. 로그인은 ${label}로 해요.`;

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <AuthHeading eyebrow="소셜 가입" title="거의 다 됐어요" description="다른 메이트에게 보여질 닉네임을 정하고 약관에 동의해 주세요." />
      <div className="-mt-5">
        <ProviderBadge pending={pending} />
      </div>
      {formError && <FormAlert>{formError}</FormAlert>}
      <Input
        label="닉네임"
        autoComplete="nickname"
        placeholder="2~20자 한글, 영문, 숫자, 밑줄"
        value={nickname}
        maxLength={20}
        onChange={(e) => {
          setNickname(e.target.value);
          setNicknameError("");
        }}
        onBlur={() => nickname && setNicknameError(validateNickname(nickname))}
        error={nicknameError}
        hint={pending.suggestedNickname && nickname === pending.suggestedNickname ? `${label} 프로필 이름으로 채웠어요. 바꿔도 돼요.` : undefined}
        required
        autoFocus
        disabled={submitting}
      />
      <p className="-mt-2 text-caption text-fg-muted">{emailNote}</p>
      <TermsAgreement value={agree} onChange={(patch) => setAgree((a) => ({ ...a, ...patch }))} privacyBody={SOCIAL_PRIVACY} />
      <Button type="submit" variant="accent" size="lg" fullWidth className="mt-2" loading={submitting} disabled={submitting || cancelling || !agree.agreeTerms || !agree.agreePrivacy}>
        {submitting ? "가입하는 중..." : "동의하고 가입하기"}
      </Button>
      <p className="text-center text-body-sm text-fg-muted">
        가입하지 않으려면{" "}
        <button type="button" onClick={cancel} disabled={submitting || cancelling} className="font-bold text-fg underline-offset-4 hover:underline">
          가입 취소
        </button>
        {" · "}
        <Link href="/terms" className="hover:text-fg">
          이용약관
        </Link>
      </p>
    </form>
  );
}
