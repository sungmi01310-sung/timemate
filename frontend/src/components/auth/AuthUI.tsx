"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, CheckCircle2 } from "lucide-react";
import { cx } from "@/lib/format";
import { passwordRules, readSearchParam, safeNextPath } from "@/lib/auth/policy";
import { useAuthStore } from "@/store/authStore";

/** 화면 제목 */
export function AuthHeading({ eyebrow, title, description }: { eyebrow?: string; title: ReactNode; description?: ReactNode }) {
  return (
    <div className="mb-8">
      {eyebrow && <p className="mb-3 text-body-sm font-bold text-point">{eyebrow}</p>}
      <h1 className="text-[clamp(1.75rem,2.6vw,2.25rem)] leading-[1.25] font-bold tracking-[-0.035em] break-keep">{title}</h1>
      {description && <p className="mt-3 text-body-md text-fg-muted break-keep">{description}</p>}
    </div>
  );
}

/** 폼 상단 오류/안내 박스 (스크린리더에 즉시 읽힘) */
export function FormAlert({ tone = "error", children }: { tone?: "error" | "success" | "info"; children: ReactNode }) {
  const Icon = tone === "success" ? CheckCircle2 : AlertCircle;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cx(
        "flex items-start gap-2.5 rounded-md px-4 py-3 text-body-sm font-medium",
        tone === "error" && "bg-error-soft text-error",
        tone === "success" && "bg-success-soft text-success",
        tone === "info" && "bg-info-soft text-info",
      )}
    >
      <Icon size={18} className="mt-px shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

/** 비밀번호 조건 실시간 체크리스트 */
export function PasswordChecklist({ password }: { password: string }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5" aria-label="비밀번호 조건">
      {passwordRules(password).map((r) => (
        <li key={r.label} className={cx("flex items-center gap-1 text-caption transition-colors", r.ok ? "text-success" : "text-fg-muted")}>
          <Check size={14} strokeWidth={3} aria-hidden className={r.ok ? "opacity-100" : "opacity-40"} />
          {r.label}
          <span className="sr-only">{r.ok ? "충족" : "미충족"}</span>
        </li>
      ))}
    </ul>
  );
}

/** 브랜드 스타일 체크박스 (터치 영역 44px 이상) */
export function CheckboxRow({
  checked,
  onChange,
  children,
  trailing,
  strong,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  trailing?: ReactNode;
  strong?: boolean;
  id?: string;
}) {
  return (
    <div className="flex min-h-11 items-center gap-2">
      <label htmlFor={id} className="flex min-h-11 flex-1 cursor-pointer items-center gap-3 select-none">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span
          aria-hidden
          className={cx(
            "flex size-[22px] shrink-0 items-center justify-center rounded-[6px] border-2 transition-colors",
            "peer-focus-visible:shadow-[0_0_0_3px_rgb(56_103_237/0.3)]",
            checked ? "border-point bg-point text-white" : "border-border-strong bg-surface text-transparent",
          )}
        >
          <Check size={14} strokeWidth={3.5} />
        </span>
        <span className={cx("text-body-md", strong ? "font-bold text-fg" : "text-fg-secondary")}>{children}</span>
      </label>
      {trailing}
    </div>
  );
}

/** 단계 표시 (회원가입) */
export function StepIndicator({ steps, current, label = "회원가입" }: { steps: string[]; current: number; label?: string }) {
  return (
    <ol className="mb-8 flex items-center gap-2" aria-label={`${label} ${steps.length}단계 중 ${current + 1}단계`}>
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex min-w-0 flex-1 flex-col gap-2" aria-current={active ? "step" : undefined}>
            <span className={cx("h-1.5 rounded-full transition-colors", done ? "bg-navy" : active ? "bg-point" : "bg-gray-200")} />
            <span className={cx("truncate text-caption font-semibold", active ? "text-fg" : done ? "text-fg-secondary" : "text-fg-disabled")}>
              <span className="mr-1 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
              <span className="hidden sm:inline">{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * 이미 로그인한 사용자가 로그인·회원가입 화면에 오면 원래 가려던 곳(또는 홈)으로 보낸다.
 * "처음 확인된 상태"가 로그인일 때만 동작한다 → 이 화면에서 방금 로그인/가입한 경우는
 * 각 화면이 직접 다음 화면으로 이동시키므로 간섭하지 않는다.
 */
export function useRedirectIfAuthenticated() {
  const status = useAuthStore((s) => s.status);
  const router = useRouter();
  const firstResolved = useRef<"authenticated" | "guest" | null>(null);

  useEffect(() => {
    if (status === "loading" || status === "unavailable" || firstResolved.current) return;
    firstResolved.current = status;
    if (status === "authenticated") router.replace(safeNextPath(readSearchParam("next")));
  }, [status, router]);

  return status;
}
