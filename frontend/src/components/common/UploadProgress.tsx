"use client";

import { AlertCircle, RotateCw, X } from "lucide-react";
import type { UploadState } from "@/lib/useImageUpload";
import { cx } from "@/lib/format";

const LABEL: Record<string, string> = {
  preparing: "업로드 준비 중…",
  uploading: "올리는 중",
  verifying: "이미지 확인 중…",
  done: "업로드 완료",
};

/**
 * 업로드 상태 한 줄 — 진행률 막대 + 취소 / 오류 안내 + 다시 시도
 * idle 이면 아무것도 그리지 않는다.
 */
export function UploadProgress({ state, onCancel, onRetry, className }: { state: UploadState; onCancel?: () => void; onRetry?: () => void; className?: string }) {
  if (state.status === "idle" || state.status === "done") return null;

  if (state.status === "error") {
    return (
      <div role="alert" className={cx("flex items-center gap-2 text-caption text-error", className)}>
        <AlertCircle size={14} aria-hidden className="shrink-0" />
        <span className="min-w-0 flex-1">{state.error}</span>
        {state.retryable && onRetry ? (
          <button type="button" onClick={onRetry} className="inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 font-semibold text-point hover:bg-point-soft">
            <RotateCw size={12} aria-hidden />
            다시 시도
          </button>
        ) : (
          !state.retryable && <span className="shrink-0 text-fg-muted">다른 이미지를 골라 주세요.</span>
        )}
      </div>
    );
  }

  const determinate = state.status === "uploading";
  return (
    <div className={cx("flex items-center gap-2 text-caption text-fg-muted", className)} aria-live="polite">
      <div
        className="relative h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-divider"
        role="progressbar"
        aria-label="이미지 업로드"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={determinate ? state.progress : undefined}
      >
        <div
          className={cx("absolute inset-y-0 left-0 rounded-full bg-point transition-[width] duration-200", !determinate && "animate-pulse")}
          style={{ width: determinate ? `${Math.max(4, state.progress)}%` : state.status === "verifying" ? "100%" : "12%" }}
        />
      </div>
      <span className="shrink-0 tabular-nums">
        {LABEL[state.status]}
        {determinate && ` ${state.progress}%`}
      </span>
      {onCancel && state.status !== "verifying" && (
        <button type="button" onClick={onCancel} aria-label="업로드 취소" className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-divider">
          <X size={12} aria-hidden />
        </button>
      )}
    </div>
  );
}
