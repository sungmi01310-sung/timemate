"use client";

import { Check, X } from "lucide-react";
import type { BookingDetail } from "@/lib/api/bookings";
import { formatKstDateTime } from "@/lib/booking/policy";
import { cx } from "@/lib/format";
import { useNow } from "@/lib/useNow";

type StepState = "done" | "current" | "todo" | "stopped";
export type TradeStep = { label: string; at: string | null; state: StepState; note?: string };

/**
 * 거래 진행 단계 — 서버가 준 상태·시각만으로 계산한다 (화면에서 상태를 만들지 않음).
 * 신청 → 제공자 수락 → 거래 확정·코인 잠금 → 재능 교환 → 신청자/제공자 완료 확인 → 코인 정산
 * 거절·취소·문제 신고면 그 지점에서 멈춘 단계로 바꾼다.
 */
export function tradeSteps(b: BookingDetail, now: number | null): TradeStep[] {
  const started = now !== null && Date.parse(b.startAt) <= now;
  const accepted = b.histories.find((h) => h.newStatus === "ACCEPTED");
  const ended = b.status === "REJECTED" || b.status === "CANCELLED";

  const steps: TradeStep[] = [
    { label: "재능 신청", at: b.createdAt, state: "done" },
    { label: "제공자 수락", at: accepted?.createdAt ?? null, state: accepted ? "done" : "todo" },
    { label: "거래 확정 · 코인 잠금", at: b.confirmedAt, state: b.confirmedAt ? "done" : "todo", note: b.coinLock ? `${b.coinLock.amount} TC 잠금` : undefined },
    { label: "재능 교환 진행", at: b.confirmedAt && started ? b.startAt : null, state: b.confirmedAt && started ? "done" : "todo" },
    { label: "신청자 완료 확인", at: b.requesterCompletedAt, state: b.requesterCompletedAt ? "done" : "todo" },
    { label: "제공자 완료 확인", at: b.providerCompletedAt, state: b.providerCompletedAt ? "done" : "todo" },
    { label: "코인 정산", at: b.settlement?.settledAt ?? null, state: b.settlement ? "done" : "todo", note: b.settlement ? `${b.settlement.amount} TC 정산` : undefined },
  ];

  if (ended || b.status === "DISPUTED") {
    const cut = steps.findIndex((s) => s.state === "todo");
    const label = b.status === "REJECTED" ? "거절됨" : b.status === "CANCELLED" ? "취소됨" : "문제 신고 · 정산 보류";
    const at = b.status === "CANCELLED" ? b.cancelledAt : b.status === "DISPUTED" ? (b.dispute?.createdAt ?? null) : (b.histories.at(-1)?.createdAt ?? null);
    const note = b.status === "CANCELLED" && b.coinLock?.status === "RELEASED" ? `${b.coinLock.amount} TC 반환` : undefined;
    steps.splice(cut === -1 ? steps.length : cut, steps.length, { label, at, state: "stopped", note });
  } else {
    const next = steps.findIndex((s) => s.state === "todo");
    if (next !== -1) steps[next].state = "current";
  }
  return steps;
}

/** 세로 타임라인 (거래 상세·채팅 거래 패널 공용) */
export function TradeProgress({ booking, compact = false }: { booking: BookingDetail; compact?: boolean }) {
  const now = useNow();
  const steps = tradeSteps(booking, now);
  return (
    <ol className="flex flex-col" aria-label="거래 진행 단계">
      {steps.map((s, i) => (
        <li key={s.label} className={cx("relative flex gap-3", compact ? "pb-3" : "pb-5", "last:pb-0")}>
          {i < steps.length - 1 && (
            <span aria-hidden className={cx("absolute left-[11px] w-0.5", compact ? "top-6 h-[calc(100%-18px)]" : "top-6 h-[calc(100%-16px)]", s.state === "done" ? "bg-point" : "bg-divider")} />
          )}
          <span
            aria-hidden
            className={cx(
              "relative z-[1] flex size-6 shrink-0 items-center justify-center rounded-full",
              s.state === "done" && "bg-point text-white",
              s.state === "current" && "bg-white text-point ring-2 ring-point",
              s.state === "todo" && "bg-white text-fg-disabled ring-1 ring-divider",
              s.state === "stopped" && "bg-error text-white",
            )}
          >
            {s.state === "done" ? <Check size={13} strokeWidth={3} /> : s.state === "stopped" ? <X size={13} strokeWidth={3} /> : <span className="size-1.5 rounded-full bg-current" />}
          </span>
          <div className="min-w-0 pt-0.5">
            <p className={cx("font-semibold", compact ? "text-body-sm" : "text-body-md", s.state === "todo" && "font-medium text-fg-muted", s.state === "stopped" && "text-error")}>
              {s.label}
              {s.state === "current" && <span className="ml-1.5 text-caption font-semibold text-point">다음 단계</span>}
              <span className="sr-only">{s.state === "done" ? " (완료)" : s.state === "current" ? " (다음 단계)" : s.state === "stopped" ? " (중단)" : ""}</span>
            </p>
            {(s.at || s.note) && (
              <p className="mt-0.5 text-caption text-fg-muted">
                {s.at && formatKstDateTime(s.at)}
                {s.note && `${s.at ? " · " : ""}${s.note}`}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 코인 잠금 상태 — 서버의 coinLock·settlement 값만으로 정한다 */
export function coinLockState(b: Pick<BookingDetail, "coinLock" | "settlement" | "status">): { label: string; tone: "muted" | "locked" | "hold" | "returned" | "settled"; hint: string } {
  if (b.settlement) return { label: "정산 완료", tone: "settled", hint: `${formatKstDateTime(b.settlement.settledAt)} 제공자에게 정산됐어요.` };
  if (!b.coinLock) return { label: "잠금 전", tone: "muted", hint: "신청자가 거래를 확정하면 필요한 코인이 잠겨요." };
  if (b.coinLock.status === "RELEASED") return { label: "반환됨", tone: "returned", hint: "취소되어 잠긴 코인이 신청자에게 돌아갔어요." };
  if (b.status === "DISPUTED") return { label: "잠금 중 (정산 보류)", tone: "hold", hint: "문제 신고가 확인될 때까지 코인이 잠긴 채 보관돼요." };
  return { label: "잠금 중", tone: "locked", hint: "양쪽이 완료를 확인하면 제공자에게 정산돼요. 시작 전 취소 시 반환돼요." };
}

const LOCK_TONE = {
  muted: "bg-gray-100 text-fg-secondary",
  locked: "bg-point-soft text-point-strong",
  hold: "bg-warning-soft text-warning",
  returned: "bg-gray-100 text-fg-secondary",
  settled: "bg-success-soft text-success",
} as const;

export function CoinLockBadge({ booking }: { booking: Pick<BookingDetail, "coinLock" | "settlement" | "status"> }) {
  const s = coinLockState(booking);
  return <span className={cx("inline-flex h-6 items-center rounded-sm px-2 text-caption font-bold", LOCK_TONE[s.tone])}>{s.label}</span>;
}
