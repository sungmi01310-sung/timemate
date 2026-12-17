"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleCheckBig, LinkIcon } from "lucide-react";
import { Button, PasswordInput, Spinner } from "@/components/common";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { readSearchParam, validatePassword, validatePasswordConfirm } from "@/lib/auth/policy";
import { useAuthStore } from "@/store/authStore";
import { AuthHeading, FormAlert, PasswordChecklist } from "./AuthUI";

type Phase = "checking" | "invalid" | "form" | "done";

/**
 * 비밀번호 재설정 (/reset-password?token=...)
 * - 진입 시 토큰 유효성만 확인 (소모하지 않음)
 * - 저장 시 토큰은 1회 사용 후 폐기, 모든 기기의 로그인 세션 종료
 * 이메일 주소만으로는 비밀번호를 바꿀 수 없다 — 반드시 서버가 발급한 일회용 토큰이 필요하다.
 */
export function ResetPasswordForm() {
  const clearAuth = useAuthStore((s) => s.clear);
  const [phase, setPhase] = useState<Phase>("checking");
  // StrictMode 에서 effect 가 두 번 실행돼도 안전하도록 토큰은 최초 1회만 읽는다
  const [token] = useState(() => readSearchParam("token") ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    const t = token;
    // 주소창·방문 기록에 토큰이 남지 않도록 URL 에서 제거
    window.history.replaceState(null, "", window.location.pathname);
    let cancelled = false;
    const check = t.length === 43 ? authApi.verifyResetToken(t).then(({ data }) => data.valid) : Promise.resolve(false);
    void check
      .catch(() => false)
      .then((valid) => {
        if (cancelled) return;
        setPhase(valid ? "form" : "invalid");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    const next = { password: validatePassword(password), confirm: validatePasswordConfirm(password, confirm) };
    setErrors(next);
    setFormError("");
    if (next.password || next.confirm) return;

    lock.current = true;
    setLoading(true);
    try {
      await authApi.resetPassword(token, password, confirm);
      clearAuth(); // 서버에서 모든 세션이 종료되므로 로컬 상태도 정리
      setPassword("");
      setConfirm("");
      setPhase("done");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "비밀번호 변경 중 문제가 발생했습니다.";
      if (message.includes("만료") || message.includes("사용")) setPhase("invalid");
      else setFormError(message);
    } finally {
      lock.current = false;
      setLoading(false);
    }
  };

  if (phase === "checking") {
    return (
      <div className="flex justify-center py-16 text-fg-muted">
        <Spinner size={28} label="링크를 확인하고 있어요" />
      </div>
    );
  }

  if (phase === "invalid") {
    return (
      <div className="flex flex-col">
        <span className="mb-6 flex size-16 items-center justify-center rounded-full bg-error-soft text-error">
          <LinkIcon size={28} aria-hidden />
        </span>
        <AuthHeading title="링크를 사용할 수 없어요" description="재설정 링크가 만료되었거나 이미 사용되었어요. 링크는 발급 후 30분 동안 한 번만 사용할 수 있어요." />
        <Button href="/find-password" size="lg" fullWidth>
          비밀번호 찾기 다시 하기
        </Button>
      </div>
    );
  }

  if (phase === "done") {
    return (
      <div className="flex flex-col">
        <span className="mb-6 flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
          <CircleCheckBig size={30} aria-hidden />
        </span>
        <AuthHeading title="비밀번호가 변경되었어요" description="보안을 위해 모든 기기에서 로그아웃되었어요. 새 비밀번호로 다시 로그인해 주세요." />
        <Button href="/login" size="lg" fullWidth>
          로그인하기
        </Button>
      </div>
    );
  }

  return (
    <>
      <AuthHeading title="새 비밀번호 설정" description="이전에 사용하지 않은 안전한 비밀번호를 입력해 주세요." />
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
        {formError && <FormAlert>{formError}</FormAlert>}
        <div className="flex flex-col gap-2.5">
          <PasswordInput
            label="새로운 비밀번호"
            autoComplete="new-password"
            placeholder="영문, 숫자 포함 8자 이상"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
            disabled={loading}
            autoFocus
          />
          <PasswordChecklist password={password} />
        </div>
        <PasswordInput
          label="새로운 비밀번호 확인"
          autoComplete="new-password"
          placeholder="비밀번호를 한 번 더 입력해 주세요"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={errors.confirm}
          success={confirm && password === confirm ? "비밀번호가 일치해요." : undefined}
          disabled={loading}
        />
        <Button type="submit" size="lg" fullWidth loading={loading} disabled={loading}>
          비밀번호 변경
        </Button>
      </form>
    </>
  );
}
