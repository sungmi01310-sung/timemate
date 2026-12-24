"use client";

import { useEffect, useState } from "react";
import { CircleCheckBig, LinkIcon } from "lucide-react";
import { Button, Spinner } from "@/components/common";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { readSearchParam } from "@/lib/auth/policy";
import { useAuthStore } from "@/store/authStore";
import { AuthHeading } from "./AuthUI";

type Phase = { kind: "checking" } | { kind: "done" } | { kind: "invalid"; message: string };

/**
 * 토큰은 한 번만 쓸 수 있다 → 같은 토큰으로 두 번 확인하지 않도록 모듈 단위로 결과를 공유한다
 * (개발 모드 StrictMode 에서 effect 가 두 번 실행돼도 서버 요청은 한 번)
 */
const confirming = new Map<string, Promise<Phase>>();

function confirmOnce(token: string) {
  let p = confirming.get(token);
  if (!p) {
    p = authApi
      .confirmEmailVerification(token)
      .then((): Phase => ({ kind: "done" }))
      .catch(
        (e): Phase => ({
          kind: "invalid",
          message: e instanceof ApiError && e.status === 400 ? e.message : "지금은 인증을 확인하지 못했어요. 잠시 후 메일의 링크를 다시 눌러 주세요.",
        }),
      );
    confirming.set(token, p);
  }
  return p;
}

/**
 * 이메일 인증 (/verify-email?token=...)
 * - 메일 링크의 일회용 토큰(30분)을 서버에 보내 확인한다. 로그인하지 않아도 된다.
 * - 주소창·방문 기록에 토큰이 남지 않도록 URL 에서 바로 지운다.
 * - 성공 화면은 서버가 성공을 돌려준 뒤에만 보인다.
 */
export function VerifyEmailResult() {
  const member = useAuthStore((s) => s.member);
  const setMember = useAuthStore((s) => s.setMember);
  const [token] = useState(() => readSearchParam("token") ?? "");
  const [phase, setPhase] = useState<Phase>({ kind: "checking" });

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
    let cancelled = false;
    const run: Promise<Phase> = token.length === 43 ? confirmOnce(token) : Promise.resolve({ kind: "invalid", message: "인증 링크가 올바르지 않아요." });
    void run.then((result) => {
      if (!cancelled) setPhase(result);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // 로그인 중이면 화면의 회원 정보도 인증됨으로 맞춘다 (서버 기준 — 성공 응답 이후에만)
  useEffect(() => {
    if (phase.kind === "done" && member && !member.emailVerified) setMember({ ...member, emailVerified: true });
  }, [phase, member, setMember]);

  if (phase.kind === "checking") {
    return (
      <div className="flex justify-center py-16 text-fg-muted">
        <Spinner size={28} label="인증 링크를 확인하고 있어요" />
      </div>
    );
  }

  if (phase.kind === "invalid") {
    return (
      <div className="flex flex-col">
        <span className="mb-6 flex size-16 items-center justify-center rounded-full bg-error-soft text-error">
          <LinkIcon size={28} aria-hidden />
        </span>
        <AuthHeading title="인증하지 못했어요" description={`${phase.message} 인증 메일은 마이페이지에서 다시 받을 수 있어요.`} />
        <Button href={member ? "/my" : "/login"} size="lg" fullWidth>
          {member ? "마이페이지로 가기" : "로그인하기"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <span className="mb-6 flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
        <CircleCheckBig size={30} aria-hidden />
      </span>
      <AuthHeading title="이메일 인증이 완료되었어요" description="이제 신청·예약 확정·정산 같은 거래 안내를 메일로도 받을 수 있어요." />
      <Button href={member ? "/my" : "/login"} size="lg" fullWidth>
        {member ? "마이페이지로 가기" : "로그인하기"}
      </Button>
    </div>
  );
}
