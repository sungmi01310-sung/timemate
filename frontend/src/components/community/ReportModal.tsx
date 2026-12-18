"use client";

import { useRef, useState } from "react";
import { Button, Modal, Textarea } from "@/components/common";
import { ApiError } from "@/lib/api/client";
import { createReport, REPORT_REASONS, type ReportReason } from "@/lib/api/community";
import { cx } from "@/lib/format";
import { toast } from "@/store/toastStore";

export interface ReportTarget {
  type: "POST" | "COMMENT";
  id: number;
}

/** 신고 모달 — 서버가 저장에 성공했을 때만 "접수됨"을 알린다. 신고해도 글이 자동으로 사라지지 않는다. */
export function ReportModal({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [description, setDescription] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  const close = () => {
    if (sending) return;
    setReason(null);
    setDescription("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!target || lock.current) return;
    if (!reason) return setError("신고 사유를 선택해 주세요.");
    lock.current = true;
    setSending(true);
    setError(null);
    try {
      await createReport({ targetType: target.type, targetId: target.id, reason, description: description.trim() || undefined });
      toast.success("신고가 접수되었어요. 검토 후 조치할게요.");
      setSending(false);
      lock.current = false;
      close();
    } catch (e) {
      setError(e instanceof ApiError && e.status !== 0 ? e.message : "신고를 접수하지 못했어요. 다시 시도해 주세요.");
      setSending(false);
      lock.current = false;
    }
  };

  return (
    <Modal
      open={target !== null}
      onClose={close}
      title={target?.type === "COMMENT" ? "댓글 신고" : "게시글 신고"}
      footer={
        <>
          <Button variant="secondary" fullWidth onClick={close} disabled={sending}>
            취소
          </Button>
          <Button variant="danger" fullWidth loading={sending} onClick={() => void submit()}>
            신고하기
          </Button>
        </>
      }
    >
      <fieldset>
        <legend className="mb-2 text-body-sm text-fg-muted">신고 사유를 선택해 주세요. 같은 대상은 한 번만 신고할 수 있어요.</legend>
        <div role="radiogroup" className="grid grid-cols-2 gap-2">
          {REPORT_REASONS.map((r) => (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={reason === r.value}
              onClick={() => setReason(r.value)}
              className={cx("h-10 rounded-md border px-3 text-body-sm font-medium", reason === r.value ? "border-navy bg-navy text-white" : "border-divider bg-surface hover:border-navy")}
            >
              {r.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="mt-3">
        <Textarea label="상세 내용 (선택)" maxLength={500} showCount rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-caption text-error">
          {error}
        </p>
      )}
    </Modal>
  );
}
