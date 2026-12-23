"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Lock } from "lucide-react";
import { Button, ConfirmModal, Modal, Select, Textarea } from "@/components/common";
import { ApiError } from "@/lib/api/client";
import { bookingApi, newIdempotencyKey, type Booking } from "@/lib/api/bookings";
import { DISPUTE_DESCRIPTION_LIMITS, DISPUTE_REASONS, REASON_MAX, formatBookingRange, type DisputeReason } from "@/lib/booking/policy";
import { useAuthStore } from "@/store/authStore";
import { refreshWallet, useWallet } from "@/store/walletStore";
import { toast } from "@/store/toastStore";
import { cx } from "@/lib/format";

type Kind = "accept" | "reject" | "cancel" | "confirm" | "complete" | "dispute";

/** 코인이 움직이는 동작 — Idempotency-Key 를 보낸다 */
const PAYMENT_KINDS: Kind[] = ["confirm", "complete", "cancel"];

/** 결제 오류 코드별 안내 (서버 문구가 있으면 서버 문구 우선) */
const PAYMENT_ERROR_HINT: Record<string, string> = {
  INSUFFICIENT_BALANCE: "사용 가능한 코인이 부족해요.",
  COIN_ALREADY_LOCKED: "이미 확정된 거래예요.",
  ALREADY_SETTLED: "이미 정산이 끝난 거래예요.",
  ALREADY_REFUNDED: "이미 취소되어 코인이 반환된 거래예요.",
  TRANSACTION_CONFLICT: "다른 요청과 동시에 처리되었어요. 최신 상태를 확인해 주세요.",
  IDEMPOTENCY_CONFLICT: "요청 내용이 바뀌었어요. 새로고침 후 다시 시도해 주세요.",
};

/** 응답을 받지 못해 서버에서 처리됐는지 알 수 없는 경우 (네트워크 끊김·503) */
const isUncertain = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.code === "DATABASE_ERROR" || e.status === 503);

/**
 * 거래 버튼 + 확인 모달 — 거래 관리 목록과 거래 상세에서 함께 사용
 *
 * - 버튼은 서버가 준 actions 로만 보여준다.
 * - 처리 결과는 서버 응답(message)으로 안내하고, 성공·실패 모두 onDone() 으로 최신 상태를 다시 불러온다.
 *   실패하면 성공 화면을 띄우지 않는다.
 * - 확정·완료 확인·취소는 모달을 열 때 Idempotency-Key 를 하나 만들고, 같은 동작을 다시 보낼 때 그 키를 재사용한다 (STEP 15).
 *   응답을 받지 못한 경우(네트워크·503)는 "결과 확인 중"으로 상세를 다시 조회하고, 같은 키로 다시 시도해도 코인은 한 번만 움직인다.
 * - 코인 잔액은 화면에서 계산해 바꾸지 않는다. 처리 후 refreshWallet() 으로 서버 값을 다시 받는다.
 *   (확정 모달의 "확정 후 코인"은 안내용 미리보기일 뿐, 실제 차감은 서버가 잔액을 다시 검증한 뒤 한다)
 */
export function TradeActions({ booking: b, onDone, className }: { booking: Booking; onDone: () => void; className?: string }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [reason, setReason] = useState("");
  const [disputeReason, setDisputeReason] = useState<DisputeReason | "">("");
  const [busy, setBusy] = useState(false);
  /** 결과를 알 수 없는 요청 뒤 안내 (같은 키로 다시 시도 가능) */
  const [uncertain, setUncertain] = useState(false);
  /** 이번 동작의 멱등성 키 — 동작 종류·사유가 같으면 재사용, 바뀌면 새로 만든다 */
  const keyRef = useRef<{ sig: string; key: string } | null>(null);
  const a = b.actions;

  const open = (k: Kind) => {
    setReason("");
    setDisputeReason("");
    setUncertain(false);
    keyRef.current = null;
    setKind(k);
  };
  const close = () => {
    if (busy) return;
    setKind(null);
    setUncertain(false);
    keyRef.current = null;
  };

  /** 상세를 다시 받아 해당 버튼이 사라졌으면(= 서버에서 이미 처리됨) true. 조회도 실패하면 false */
  const checkProcessed = async (k: Kind) => {
    try {
      const d = await bookingApi.detail(b.id);
      return !(k === "confirm" ? d.actions.canConfirm : k === "complete" ? d.actions.canComplete : d.actions.canCancel);
    } catch {
      return false;
    }
  };

  const keyFor = (k: Kind, r?: string) => {
    const sig = `${k}:${b.id}:${r ?? ""}`;
    if (keyRef.current?.sig !== sig) keyRef.current = { sig, key: newIdempotencyKey() };
    return keyRef.current.key;
  };

  const run = async () => {
    if (!kind) return;
    setBusy(true);
    try {
      const r = reason.trim() || undefined;
      const key = PAYMENT_KINDS.includes(kind) ? keyFor(kind, kind === "cancel" ? r : undefined) : undefined;
      const res =
        kind === "accept"
          ? await bookingApi.accept(b.id)
          : kind === "reject"
            ? await bookingApi.reject(b.id, r)
            : kind === "cancel"
              ? await bookingApi.cancel(b.id, r, key)
              : kind === "confirm"
                ? await bookingApi.confirm(b.id, key)
                : kind === "complete"
                  ? await bookingApi.complete(b.id, key)
                  : await bookingApi.dispute(b.id, { reason: disputeReason as DisputeReason, description: reason.trim() });
      toast.success(res.message);
      setKind(null);
      setUncertain(false);
      keyRef.current = null;
    } catch (e) {
      if (PAYMENT_KINDS.includes(kind) && isUncertain(e)) {
        // 처리 여부를 모른다 → 성공으로 표시하지 않고 서버 상세를 다시 조회해 확인한다
        const processed = await checkProcessed(kind);
        if (processed) {
          toast.success("요청이 처리된 것을 확인했어요.");
          setKind(null);
          setUncertain(false);
          keyRef.current = null;
        } else {
          // 아직 처리되지 않았거나 확인 불가 → 모달과 키를 유지 (같은 키로 다시 시도하면 서버가 한 번만 처리)
          setUncertain(true);
        }
      } else {
        const hint = e instanceof ApiError && e.code ? PAYMENT_ERROR_HINT[e.code] : undefined;
        toast.error(e instanceof ApiError ? (/[가-힣]/.test(e.message) ? e.message : (hint ?? e.message)) : "처리하지 못했어요. 잠시 후 다시 시도해 주세요.");
        setKind(null);
        setUncertain(false);
        keyRef.current = null;
      }
    } finally {
      setBusy(false);
      refreshWallet(); // 성공·실패 모두 서버 잔액으로 다시 표시
      onDone();
    }
  };

  const any = a.canAccept || a.canReject || a.canConfirm || a.canCancel || a.canComplete || a.canDispute;
  const other = b.role === "PROVIDER" ? b.requesterCompletedAt : b.providerCompletedAt;
  const confirmedCancel = b.status === "CONFIRMED";

  return (
    <>
      {any && (
        <div className={cx("flex flex-wrap justify-end gap-2", className)}>
          {a.canReject && (
            <Button size="sm" variant="outline" onClick={() => open("reject")}>
              거절
            </Button>
          )}
          {a.canAccept && (
            <Button size="sm" onClick={() => open("accept")}>
              수락
            </Button>
          )}
          {a.canCancel && (
            <Button size="sm" variant="outline" onClick={() => open("cancel")}>
              {confirmedCancel ? "예약 취소" : "신청 취소"}
            </Button>
          )}
          {a.canConfirm && (
            <Button size="sm" onClick={() => open("confirm")}>
              거래 확정
            </Button>
          )}
          {a.canDispute && (
            <Button size="sm" variant="ghost" onClick={() => open("dispute")}>
              문제 신고
            </Button>
          )}
          {a.canComplete && (
            <Button size="sm" variant="accent" onClick={() => open("complete")}>
              완료 확인
            </Button>
          )}
        </div>
      )}

      <ConfirmModal
        open={kind === "accept"}
        onClose={close}
        onConfirm={run}
        loading={busy}
        title="이 신청을 수락할까요?"
        description={`${formatBookingRange(b.startAt, b.endAt)} · ${b.requester.nickname}님. 수락 후 신청자가 거래를 확정하면 코인이 잠기고 예약이 확정돼요.`}
        confirmText="수락하기"
      />

      <ConfirmModal
        open={kind === "complete"}
        onClose={close}
        onConfirm={run}
        loading={busy}
        title="약속한 재능 교환이 정상적으로 완료되었나요?"
        description={
          <>
            {other
              ? `상대방은 이미 완료를 확인했어요. 확인하면 잠긴 ${b.requiredTimeCoin} TC 가 바로 ${b.provider.nickname}님에게 정산돼요.`
              : `상대방도 완료를 확인하면 ${b.requiredTimeCoin} TC 가 정산돼요. 문제가 있었다면 완료 확인 대신 문제 신고를 해 주세요.`}
            {uncertain && <UncertainNote />}
          </>
        }
        confirmText={uncertain ? "다시 시도" : "완료 확인"}
      />

      {kind === "confirm" && <ConfirmTradeModal booking={b} busy={busy} uncertain={uncertain} onClose={close} onConfirm={run} />}

      {/* 거절 · 취소 (사유 선택) */}
      <Modal
        open={kind === "reject" || kind === "cancel"}
        onClose={close}
        title={kind === "reject" ? "신청을 거절할까요?" : confirmedCancel ? "확정된 예약을 취소할까요?" : "신청을 취소할까요?"}
        description={`${b.talent.title} · ${formatBookingRange(b.startAt, b.endAt)}`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" fullWidth onClick={close} disabled={busy}>
              닫기
            </Button>
            <Button variant="danger" fullWidth loading={busy} onClick={run}>
              {uncertain ? "다시 시도" : kind === "reject" ? "거절하기" : confirmedCancel ? "예약 취소" : "신청 취소"}
            </Button>
          </>
        }
      >
        {kind === "cancel" && confirmedCancel && (
          <p className="mb-3 rounded-md bg-info-soft px-3 py-2.5 text-body-sm">
            잠겨 있는 <b>{b.coinLock?.amount ?? b.requiredTimeCoin} TC</b> 는 신청자에게 <b>전액 반환</b>돼요. (시작 전 취소 · 위약금 없음)
          </p>
        )}
        {kind === "cancel" && uncertain && <UncertainNote className="mb-3" />}
        <Textarea
          label={kind === "reject" ? "거절 사유 (선택)" : "취소 사유 (선택)"}
          rows={3}
          maxLength={REASON_MAX}
          showCount
          value={reason}
          placeholder={kind === "reject" ? "예) 해당 날짜에 개인 일정이 생겼어요." : "예) 일정이 겹쳐서 취소합니다."}
          hint="상대방에게 보여요."
          onChange={(e) => setReason(e.target.value)}
        />
      </Modal>

      {/* 문제 신고 */}
      <Modal
        open={kind === "dispute"}
        onClose={close}
        title="문제를 신고할까요?"
        description="신고하면 이 거래의 정산이 보류되고, 잠긴 코인은 운영자 확인 전까지 그대로 보관돼요."
        size="sm"
        footer={
          <>
            <Button variant="secondary" fullWidth onClick={close} disabled={busy}>
              닫기
            </Button>
            <Button
              variant="danger"
              fullWidth
              loading={busy}
              disabled={!disputeReason || reason.trim().length < DISPUTE_DESCRIPTION_LIMITS[0]}
              onClick={run}
            >
              신고하기
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Select
            label="신고 사유"
            required
            placeholder="사유를 선택해 주세요"
            value={disputeReason}
            options={DISPUTE_REASONS}
            onChange={(e) => setDisputeReason(e.target.value as DisputeReason)}
          />
          <Textarea
            label="상세 내용"
            required
            rows={4}
            maxLength={DISPUTE_DESCRIPTION_LIMITS[1]}
            showCount
            value={reason}
            placeholder="어떤 문제가 있었는지 구체적으로 적어 주세요. (5자 이상)"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </Modal>
    </>
  );
}

/** 응답을 받지 못했을 때 안내 — 성공으로 표시하지 않는다 */
function UncertainNote({ className }: { className?: string }) {
  return (
    <span role="status" className={cx("mt-3 flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-body-sm text-fg", className)}>
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />
      <span>처리 결과를 확인하지 못했어요. 최신 상태를 다시 불러왔어요. 다시 시도해도 코인은 한 번만 처리돼요.</span>
    </span>
  );
}

/** 거래 확정 모달 — 서버 지갑 값으로 "현재 / 확정 후 / 부족분"을 안내하고, 부족하면 버튼을 막는다 */
function ConfirmTradeModal({
  booking: b,
  busy,
  uncertain,
  onClose,
  onConfirm,
}: {
  booking: Booking;
  busy: boolean;
  uncertain: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const wallet = useWallet(user?.id);
  const need = b.requiredTimeCoin;
  const short = wallet.ready ? Math.max(0, need - wallet.available) : 0;

  return (
    <Modal
      open
      onClose={onClose}
      title="거래를 확정할까요?"
      description={`${b.talent.title} · ${formatBookingRange(b.startAt, b.endAt)}`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
            닫기
          </Button>
          <Button fullWidth loading={busy} disabled={!wallet.ready || short > 0} onClick={onConfirm}>
            {uncertain ? "다시 시도" : `${need} TC 잠그고 확정`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-body-sm">
        <p className="flex items-start gap-2 text-fg-secondary">
          <Lock size={16} className="mt-0.5 shrink-0 text-point" aria-hidden />
          <span>
            확정하면 필요한 코인이 바로 사용되지 않고 <b>잠금</b> 상태로 보관돼요. 양쪽이 완료를 확인하면 제공자에게 정산되고, 시작 전에 취소하면 전액 돌려받아요.
          </span>
        </p>
        {wallet.ready ? (
          <dl className="grid grid-cols-[1fr_auto] gap-y-2 rounded-xl bg-sky-tint px-4 py-3.5">
            <dt className="text-fg-muted">현재 사용 가능</dt>
            <dd className="text-right font-semibold">{wallet.available} TC</dd>
            <dt className="text-fg-muted">필요 코인</dt>
            <dd className="text-right font-semibold">- {need} TC</dd>
            <dt className="border-t border-point/15 pt-2 font-semibold text-fg">확정 후 사용 가능</dt>
            <dd className={cx("border-t border-point/15 pt-2 text-right text-body-md font-bold", short > 0 ? "text-error" : "text-point-strong")}>
              {short > 0 ? `${short} TC 부족` : `${wallet.available - need} TC`}
            </dd>
          </dl>
        ) : wallet.error ? (
          <p role="alert" className="text-error">
            지갑 정보를 불러오지 못해 확정할 수 없어요.{" "}
            <button type="button" className="font-semibold underline" onClick={() => void wallet.refresh()}>
              다시 불러오기
            </button>
          </p>
        ) : (
          <p className="text-fg-muted">지갑 정보를 불러오는 중…</p>
        )}
        {uncertain && <UncertainNote className="mt-0" />}
        <p className="text-caption text-fg-muted">Time Coin 은 현금이 아니에요. 별도 결제(카드·계좌)는 없고 보유한 코인만 잠가요.</p>
        {short > 0 && (
          <p className="flex items-start gap-2 rounded-md bg-error-soft px-3 py-2.5">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-error" aria-hidden />
            <span>
              사용 가능한 코인이 {short} TC 부족해요. 내 재능을 1시간 나누면 1 TC 가 적립돼요.{" "}
              <Link href="/talents/new" className="font-semibold underline">
                재능 등록하기
              </Link>
            </span>
          </p>
        )}
      </div>
    </Modal>
  );
}
