"use client";

import { useEffect, useState } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/common";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";

/**
 * 이메일 미인증 안내 (STEP 16)
 * - 미인증이어도 이용 제한은 없다. 거래 안내 메일만 보내지 않으므로 그 사실과 인증 방법만 알린다.
 * - 이메일이 없는 소셜 계정·이미 인증된 계정에는 보이지 않는다.
 * - 재발송은 서버가 60초·1시간 5번으로 제한하고, 화면도 60초 동안 버튼을 잠근다.
 */
export function EmailVerifyBanner() {
  const member = useAuthStore((s) => s.member);
  const setMember = useAuthStore((s) => s.setMember);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (!member?.memberEmail || member.emailVerified !== false) return null;

  const send = async () => {
    setSending(true);
    try {
      const { data, message } = await authApi.requestEmailVerification();
      if (data.alreadyVerified) setMember({ ...member, emailVerified: true });
      else setCooldown(data.cooldownSeconds || 60);
      toast.success(message);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
      if (e instanceof ApiError && e.status === 429) setCooldown(60);
    } finally {
      setSending(false);
    }
  };

  return (
    <div role="status" className="mb-5 flex flex-col gap-3 rounded-2xl border border-point/25 bg-point-soft px-4 py-3.5 sm:flex-row sm:items-center">
      <MailCheck size={20} aria-hidden className="shrink-0 text-point-strong max-sm:hidden" />
      <p className="min-w-0 flex-1 text-body-sm text-fg">
        <strong className="font-semibold">이메일 인증을 완료해 주세요.</strong>{" "}
        <span className="text-fg-secondary">인증하면 신청·예약 확정·정산 안내를 {member.memberEmail} 로 받을 수 있어요.</span>
      </p>
      <Button type="button" size="sm" variant="outline" loading={sending} disabled={sending || cooldown > 0} onClick={() => void send()} className="shrink-0">
        {cooldown > 0 ? `다시 보내기 (${cooldown}초)` : "인증 메일 보내기"}
      </Button>
    </div>
  );
}
