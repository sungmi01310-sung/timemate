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
import { SocialButtons, useSocialError } from "./SocialButtons";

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
  /** 소셜 로그인 실패·취소로 돌아왔을 때의 안내 (?social_error=) */
  const [socialError, setSocialError] = useSocialError();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;

    const next = { email: validateEmail(email), password: password ? "" : "비밀번호를 입력해 주세요." };
    setErrors(next);
    setFormError("");
    setSocialError("");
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
      <AuthHeading title="다시 만나서 반가워요" description="오늘은 어떤 시간을 나눠 볼까요? 이메일 또는 간편 로그인으로 시작해 주세요." />

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
        {formError && <FormAlert>{formError}</FormAlert>}
        {!formError && socialError && <FormAlert>{socialError}</FormAlert>}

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

      <SocialButtons remember={remember} />

      <div className="mt-8 flex items-center justify-center gap-2 text-body-md">
        <span className="text-fg-muted">아직 회원이 아니신가요?</span>
        <Link href="/signup" className="font-bold text-fg underline-offset-4 hover:underline">
          회원가입
        </Link>
      </div>
    </>
  );
}
