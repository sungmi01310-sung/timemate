"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Mail, MailCheck } from "lucide-react";
import { Button, Input } from "@/components/common";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { validateEmail } from "@/lib/auth/policy";
import { AuthHeading, FormAlert } from "./AuthUI";

/**
 * 비밀번호 찾기 — 재설정 링크 요청
 * 계정 존재 여부와 관계없이 같은 안내를 보여준다 (계정 존재 여부 비노출).
 * ⚠️ 이메일 발송 서비스는 아직 없다: 개발 환경에서는 백엔드 콘솔에 링크가 출력된다.
 */
export function FindPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [requested, setRequested] = useState(false);
  const lock = useRef(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    const message = validateEmail(email);
    setError(message);
    setFormError("");
    if (message) return;

    lock.current = true;
    setLoading(true);
    try {
      await authApi.forgotPassword(email.trim().toLowerCase());
      setRequested(true);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "요청 중 문제가 발생했습니다.");
    } finally {
      lock.current = false;
      setLoading(false);
    }
  };

  if (requested) {
    return (
      <div className="flex flex-col">
        <span className="mb-6 flex size-16 items-center justify-center rounded-full bg-point-soft text-point-strong">
          <MailCheck size={30} aria-hidden />
        </span>
        <AuthHeading
          title="요청이 접수되었어요"
          description={
            <>
              <b className="text-fg">{email.trim().toLowerCase()}</b>로 가입된 계정이 있다면 비밀번호 재설정 안내가 전달됩니다. 링크는 30분 동안 한 번만 사용할 수 있어요.
            </>
          }
        />
        <FormAlert tone="info">
          <b>개발 환경 안내</b> — 이메일 발송 기능은 아직 연결되지 않았어요. 실제 메일은 발송되지 않으며, 개발 서버 콘솔(백엔드 로그)에 재설정 링크가 출력됩니다.
        </FormAlert>
        <div className="mt-8 flex flex-col gap-3">
          <Button href="/login" size="lg" fullWidth>
            로그인으로 돌아가기
          </Button>
          <Button variant="ghost" fullWidth onClick={() => setRequested(false)}>
            다른 이메일로 다시 요청하기
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Link href="/login" className="mb-4 -ml-2 inline-flex min-h-11 items-center gap-1 rounded-sm px-2 text-body-sm font-semibold text-fg-muted hover:text-fg">
        <ArrowLeft size={16} aria-hidden /> 로그인
      </Link>
      <AuthHeading title="비밀번호 찾기" description="가입한 이메일을 입력하면 비밀번호를 재설정할 수 있는 링크를 보내 드려요." />
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
        {formError && <FormAlert>{formError}</FormAlert>}
        <Input
          label="가입 이메일"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="example@timemate.kr"
          leftIcon={<Mail size={18} aria-hidden />}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError("");
          }}
          error={error}
          disabled={loading}
          autoFocus
        />
        <Button type="submit" size="lg" fullWidth loading={loading} disabled={loading}>
          재설정 링크 요청
        </Button>
      </form>
    </>
  );
}
