"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { Button, Input, PasswordInput } from "@/components/common";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { readSearchParam, safeNextPath, validateEmail } from "@/lib/auth/policy";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { AuthHeading, CheckboxRow, FormAlert, useRedirectIfAuthenticated } from "./AuthUI";

/**
 * 로그인 폼
 * 흐름: 입력 검증 → POST /api/auth/login (쿠키 발급) → 응답 회원 정보를 스토어에 저장 → next 경로(또는 홈)로 이동
 */
export function LoginForm() {
  const router = useRouter();
  const setMember = useAuthStore((s) => s.setMember);
  useRedirectIfAuthenticated();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false); // 중복 요청 방지 (state 반영 전 더블클릭 대비)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;

    const next = { email: validateEmail(email), password: password ? "" : "비밀번호를 입력해 주세요." };
    setErrors(next);
    setFormError("");
    if (next.email || next.password) return;

    submitting.current = true;
    setLoading(true);
    try {
      const { data } = await authApi.login(email.trim().toLowerCase(), password, remember);
      setMember(data);
      toast.success(`${data.memberNickname}님, 환영해요!`);
      router.replace(safeNextPath(readSearchParam("next")));
    } catch (error) {
      setPassword("");
      setFormError(error instanceof ApiError ? error.message : "로그인 중 문제가 발생했습니다.");
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <>
      <AuthHeading eyebrow="Welcome back" title="다시 만나서 반가워요" description="오늘은 어떤 시간을 나눠 볼까요? 이메일로 로그인해 주세요." />

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
        {formError && <FormAlert>{formError}</FormAlert>}

        <Input
          label="이메일"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="example@timemate.kr"
          leftIcon={<Mail size={18} aria-hidden />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => email && setErrors((p) => ({ ...p, email: validateEmail(email) }))}
          error={errors.email}
          disabled={loading}
          autoFocus
        />

        <PasswordInput
          label="비밀번호"
          autoComplete="current-password"
          placeholder="비밀번호를 입력해 주세요"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          disabled={loading}
        />

        <div className="-my-1 flex items-center justify-between gap-2">
          <CheckboxRow id="remember" checked={remember} onChange={setRemember}>
            로그인 상태 유지
          </CheckboxRow>
          <Link href="/find-password" className="shrink-0 rounded-sm px-1 py-2 text-body-sm font-semibold text-fg-muted hover:text-fg">
            비밀번호 찾기
          </Link>
        </div>

        <Button type="submit" size="lg" fullWidth loading={loading} disabled={loading}>
          {loading ? "로그인 중..." : "로그인"}
        </Button>

        <p className="text-center text-caption text-fg-muted">
          {remember ? "이 기기에서 7일 동안 로그인 상태가 유지돼요." : "브라우저를 닫으면 로그아웃돼요. 공용 PC에서는 이 옵션을 꺼 주세요."}
        </p>
      </form>

      <SocialLogin />

      <div className="mt-8 flex items-center justify-center gap-2 text-body-md">
        <span className="text-fg-muted">아직 회원이 아니신가요?</span>
        <Link href="/signup" className="font-bold text-fg underline-offset-4 hover:underline">
          회원가입
        </Link>
      </div>
    </>
  );
}

/**
 * 소셜 로그인 영역 — 카카오·구글 OAuth 는 아직 백엔드에 연동되지 않았다.
 * 실제로 로그인되는 것처럼 보이지 않도록 버튼을 비활성화하고 "준비 중"을 함께 표시한다.
 * (연동 시: 각 버튼을 백엔드 OAuth 시작 주소로 이동시키면 된다)
 */
function SocialLogin() {
  return (
    <section aria-labelledby="social-title" className="mt-10">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-divider" aria-hidden />
        <h2 id="social-title" className="text-caption font-semibold text-fg-muted">
          간편 로그인
        </h2>
        <span className="h-px flex-1 bg-divider" aria-hidden />
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled
          aria-describedby="social-pending"
          className="flex h-12 cursor-not-allowed items-center justify-center gap-2 rounded-md bg-[#FEE500] text-body-md font-semibold text-[#191919] opacity-45"
        >
          <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
            <path fill="currentColor" d="M12 3.5c-5 0-9 3.1-9 7 0 2.5 1.7 4.7 4.2 6l-.9 3.4c-.1.3.3.6.6.4l4-2.6c.4 0 .7.1 1.1.1 5 0 9-3.1 9-7s-4-7.3-9-7.3Z" />
          </svg>
          카카오
        </button>
        <button
          type="button"
          disabled
          aria-describedby="social-pending"
          className="flex h-12 cursor-not-allowed items-center justify-center gap-2 rounded-md border border-border bg-white text-body-md font-semibold text-fg opacity-45"
        >
          <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
            <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8Z" />
            <path fill="#34A853" d="M12 23c3 0 5.5-1 7.2-2.7l-3.5-2.7c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23Z" />
            <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.2a11 11 0 0 0 0 9.8l3.6-2.8Z" />
            <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.2 7.1l3.6 2.8C6.7 7.3 9.1 5.4 12 5.4Z" />
          </svg>
          Google
        </button>
      </div>
      <p id="social-pending" className="mt-3 text-center text-caption text-fg-muted">
        카카오·구글 로그인은 준비 중이에요. 지금은 이메일로 로그인해 주세요.
      </p>
    </section>
  );
}
