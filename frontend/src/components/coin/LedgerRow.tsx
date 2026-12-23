import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Gift, Lock, LogOut, RotateCcw, type LucideIcon } from "lucide-react";
import { LEDGER_META, type LedgerEntry, type LedgerType } from "@/lib/api/wallet";
import { BOOKING_STATUS_META, formatKstDateTime } from "@/lib/booking/policy";
import { cx } from "@/lib/format";

/** 원장 한 줄의 주요 변화량 — 서버가 준 delta 를 그대로 보여준다 (화면에서 잔액 계산 없음) */
function amountOf(e: LedgerEntry) {
  switch (e.type) {
    case "INITIAL_GRANT":
    case "REFUND":
    case "SETTLE_EARN":
      return { text: `+${e.availableDelta} TC`, plus: true };
    case "LOCK":
      return { text: `${e.lockedDelta} TC 잠금`, plus: false };
    case "SETTLE_SPEND":
      return { text: `${e.lockedDelta} TC`, plus: false };
    case "WITHDRAWAL_FORFEIT":
      return { text: `${e.availableDelta} TC 소멸`, plus: false };
  }
}

/** 유형별 아이콘·색 — 라벨(LEDGER_META)과 함께 표시해 색만으로 구분하지 않는다 */
const TYPE_LOOK: Record<LedgerType, { icon: LucideIcon; cls: string; note: string }> = {
  SETTLE_EARN: { icon: ArrowDownLeft, cls: "bg-point text-white", note: "정산 적립" },
  SETTLE_SPEND: { icon: ArrowUpRight, cls: "bg-gray-200 text-fg-secondary", note: "정산 · 잠금 코인 사용" },
  LOCK: { icon: Lock, cls: "bg-point-soft text-point-strong", note: "거래 확정 · 잠금" },
  REFUND: { icon: RotateCcw, cls: "bg-sub-soft text-sub-strong", note: "잠금 해제 · 반환" },
  INITIAL_GRANT: { icon: Gift, cls: "bg-sky-tint text-point-strong", note: "가입 지급" },
  WITHDRAWAL_FORFEIT: { icon: LogOut, cls: "bg-gray-100 text-fg-muted", note: "탈퇴로 소멸" },
};

/** Time Coin 원장 한 줄 (요약 화면·전체 내역 공용) */
export function LedgerRow({ entry: e }: { entry: LedgerEntry }) {
  const meta = LEDGER_META[e.type];
  const look = TYPE_LOOK[e.type];
  const Icon = look.icon;
  const amount = amountOf(e);
  const status = e.bookingStatus ? BOOKING_STATUS_META[e.bookingStatus] : null;

  return (
    <li className="flex items-start gap-3 py-4">
      <span className={cx("mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full", look.cls)} aria-hidden>
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-caption font-bold text-point-strong">{meta.label}</span>
          <span className="text-caption text-fg-muted">{look.note}</span>
          {status && <span className="rounded-sm bg-gray-100 px-1.5 text-[11px] leading-5 font-semibold text-fg-secondary">거래 {status.label}</span>}
        </p>
        <p className="mt-0.5 truncate text-body-sm font-semibold">
          {e.bookingId ? (
            <Link href={`/my/trades/${e.bookingId}`} className="hover:underline">
              {e.talentTitle ?? e.description}
            </Link>
          ) : (
            e.description
          )}
        </p>
        <p className="mt-0.5 text-caption text-fg-muted">
          {formatKstDateTime(e.createdAt)}
          {e.bookingId && ` · 거래 #${e.bookingId}`}
          {e.counterpart && ` · ${e.counterpart.nickname}`}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cx("text-body-md font-bold tracking-tight", amount.plus ? "text-point-strong" : "text-fg")}>{amount.text}</p>
        <p className="mt-0.5 text-caption text-fg-muted">
          사용 가능 {e.availableBalanceAfter} · 잠금 {e.lockedBalanceAfter}
        </p>
      </div>
    </li>
  );
}
