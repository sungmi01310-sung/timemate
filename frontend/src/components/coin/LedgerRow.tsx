import Link from "next/link";
import { Badge } from "@/components/common";
import { LEDGER_META, type LedgerEntry } from "@/lib/api/wallet";
import { formatKstDateTime } from "@/lib/booking/policy";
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

/** Time Coin 원장 한 줄 (요약 화면·전체 내역 공용) */
export function LedgerRow({ entry: e }: { entry: LedgerEntry }) {
  const meta = LEDGER_META[e.type];
  const amount = amountOf(e);
  return (
    <li className="flex items-start gap-3 py-3.5">
      <Badge tone={meta.tone} className="mt-0.5 w-16 justify-center">
        {meta.label}
      </Badge>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-semibold">
          {e.bookingId ? (
            <Link href={`/my/trades/${e.bookingId}`} className="hover:underline">
              {e.talentTitle ?? e.description}
            </Link>
          ) : (
            e.description
          )}
        </p>
        <p className="text-caption text-fg-muted">
          {formatKstDateTime(e.createdAt)}
          {e.counterpart && ` · ${e.counterpart.nickname}`}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cx("text-body-sm font-bold", amount.plus ? "text-success" : "text-fg")}>{amount.text}</p>
        <p className="text-caption text-fg-muted">
          사용 가능 {e.availableBalanceAfter} · 잠금 {e.lockedBalanceAfter}
        </p>
      </div>
    </li>
  );
}
