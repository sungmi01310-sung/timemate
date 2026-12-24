"use client";

import { AlertCircle, AlertTriangle, Ban, CheckCircle2, Clock, Coins, Info, Lock, RotateCw, Send, Trash2, XCircle, type LucideIcon } from "lucide-react";
import type { BookingStatus } from "@/lib/booking/policy";
import { Avatar } from "@/components/common";
import { chatDayLabel, chatTime } from "@/lib/chat/format";
import type { ChatMemberBrief, UiMessage } from "@/lib/chat/types";
import { cx } from "@/lib/format";
import { ChatImage } from "./ChatImage";

/** 날짜 구분선 */
export function ChatDateDivider({ iso }: { iso: string }) {
  return (
    <div role="separator" aria-label={chatDayLabel(iso)} className="my-4 flex items-center gap-3 text-caption text-fg-muted">
      <span className="h-px flex-1 bg-divider" />
      {chatDayLabel(iso)}
      <span className="h-px flex-1 bg-divider" />
    </div>
  );
}

/**
 * 거래 단계별 시스템 메시지 모양 — 서버가 저장한 systemPayload.to(바뀐 상태)만 보고 고른다.
 * 문구는 서버가 만든 content 를 그대로 쓴다 (화면에서 상태를 추측해 바꾸지 않음)
 */
const SYSTEM_KIND: Partial<Record<BookingStatus, { tag: string; icon: LucideIcon; cls: string }>> = {
  PENDING: { tag: "재능 신청", icon: Send, cls: "border-sub/40 bg-sub-soft text-sub-strong" },
  ACCEPTED: { tag: "신청 수락", icon: CheckCircle2, cls: "border-point/25 bg-point-soft text-point-strong" },
  CONFIRMED: { tag: "예약 확정 · 코인 잠금", icon: Lock, cls: "border-point bg-point text-white" },
  COMPLETED: { tag: "거래 완료 · 정산", icon: Coins, cls: "border-success/30 bg-success-soft text-success" },
  REJECTED: { tag: "신청 거절", icon: XCircle, cls: "border-divider bg-gray-100 text-fg-secondary" },
  CANCELLED: { tag: "거래 취소", icon: Ban, cls: "border-divider bg-gray-100 text-fg-secondary" },
  DISPUTED: { tag: "문제 신고", icon: AlertTriangle, cls: "border-error/30 bg-error-soft text-error" },
};
const SYSTEM_DEFAULT = { tag: "거래 안내", icon: Info, cls: "border-divider bg-surface text-fg-secondary" };

/** 거래 시스템 메시지 — 서버가 상태 변경 트랜잭션에서 만든 것만 존재한다 */
export function ChatSystemMessage({ message }: { message: UiMessage }) {
  const to = message.systemPayload?.to;
  const kind = (to && SYSTEM_KIND[to]) || SYSTEM_DEFAULT;
  const Icon = kind.icon;
  const strong = to === "CONFIRMED";
  return (
    <div role="note" className={cx("mx-auto my-4 flex w-fit max-w-[92%] items-start gap-2.5 rounded-xl border px-4 py-2.5 text-caption", kind.cls)}>
      <Icon size={16} aria-hidden className="mt-0.5 shrink-0" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[11px] font-bold tracking-wide uppercase opacity-90">{kind.tag}</span>
        <span className={cx("wrap-break-word", strong ? "text-white" : "text-fg")}>
          {message.content}
          <time dateTime={message.createdAt} className={cx("ml-1.5", strong ? "text-white/75" : "text-fg-muted")}>
            {chatTime(message.createdAt)}
          </time>
        </span>
      </span>
    </div>
  );
}

/**
 * 말풍선
 * - 내용은 React 텍스트로만 렌더링 → HTML 로 해석되지 않는다 (dangerouslySetInnerHTML 사용 안 함)
 * - 내 메시지: 전송 중 / 실패(재전송·삭제) / 상대가 아직 안 읽음(1)
 */
export function ChatMessageBubble({
  message,
  mine,
  sender,
  grouped,
  unreadByOther,
  onRetry,
  onDiscard,
}: {
  message: UiMessage;
  mine: boolean;
  sender: ChatMemberBrief | null;
  grouped: boolean;
  unreadByOther: boolean;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const failed = message.sendState === "failed";
  const sending = message.sendState === "sending";

  return (
    <div className={cx("flex gap-2", grouped ? "mt-1" : "mt-3", mine && "justify-end")} data-message-id={message.id ?? undefined}>
      {!mine && (
        <div className="w-8 shrink-0">{!grouped && sender && <Avatar name={sender.nickname} src={sender.profileImageUrl ?? undefined} size={32} />}</div>
      )}
      <div className={cx("flex max-w-[min(78%,520px)] flex-col gap-1", mine && "items-end")}>
        {!mine && !grouped && sender && <span className="text-caption text-fg-secondary">{sender.nickname}</span>}
        <div className={cx("flex items-end gap-1.5", mine && "flex-row-reverse")}>
          <span className={cx("flex flex-col gap-1", mine && "items-end")}>
            {/* 이미지(STEP 16): 파일 ID 만 받고, 보여 줄 때 짧게 유효한 주소를 받는다 */}
            {message.attachment && (
              <span className={cx(sending && "opacity-60", failed && "rounded-2xl ring-2 ring-error")}>
                <ChatImage attachment={message.attachment} localPreviewUrl={message.localPreviewUrl} mine={mine} />
              </span>
            )}
            {(!message.attachment || message.content) && (
          <p
            className={cx(
              "border px-4 py-2.5 leading-relaxed whitespace-pre-wrap wrap-anywhere",
              mine
                ? "rounded-[18px_4px_18px_18px] border-point bg-point text-white"
                : "rounded-[4px_18px_18px_18px] border-transparent bg-surface shadow-[0_1px_2px_rgb(23_25_29/0.06)]",
              sending && "opacity-60",
              failed && "border-error bg-error-soft text-fg",
            )}
          >
            {message.content}
          </p>
            )}
          </span>
          <span className="flex shrink-0 flex-col items-end text-[11px] leading-4 text-fg-muted">
            {sending ? (
              <span className="inline-flex items-center gap-0.5" role="status">
                <Clock size={11} aria-hidden />
                전송 중
              </span>
            ) : failed ? null : (
              <>
                {mine && unreadByOther && (
                  <span className="font-bold text-point-strong" aria-label="상대가 아직 읽지 않음">
                    1
                  </span>
                )}
                <time dateTime={message.createdAt}>{chatTime(message.createdAt)}</time>
              </>
            )}
          </span>
        </div>
        {failed && (
          <div className="flex items-center gap-2 text-caption" role="alert">
            <span className="inline-flex items-center gap-1 text-error">
              <AlertCircle size={13} aria-hidden />
              {message.error ?? "전송하지 못했어요."}
            </span>
            {message.retryable !== false && (
              <button type="button" onClick={onRetry} className="inline-flex items-center gap-0.5 font-semibold text-point-strong hover:underline">
                <RotateCw size={12} aria-hidden />
                재전송
              </button>
            )}
            <button type="button" onClick={onDiscard} className="inline-flex items-center gap-0.5 text-fg-muted hover:underline" aria-label="보내지 못한 메시지 삭제">
              <Trash2 size={12} aria-hidden />
              삭제
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
