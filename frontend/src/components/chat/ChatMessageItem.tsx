"use client";

import { AlertCircle, Clock, Info, RotateCw, Trash2 } from "lucide-react";
import { Avatar } from "@/components/common";
import { chatDayLabel, chatTime } from "@/lib/chat/format";
import type { ChatMemberBrief, UiMessage } from "@/lib/chat/types";
import { cx } from "@/lib/format";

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

/** 거래 시스템 메시지 — 서버가 상태 변경 트랜잭션에서 만든 것만 존재한다 */
export function ChatSystemMessage({ message }: { message: UiMessage }) {
  return (
    <div role="note" className="mx-auto my-3 flex w-fit max-w-[92%] items-start gap-1.5 rounded-md bg-secondary-soft px-3.5 py-2 text-caption text-secondary">
      <Info size={14} aria-hidden className="mt-0.5 shrink-0" />
      <span>
        {message.content}
        <time dateTime={message.createdAt} className="ml-1.5 text-fg-muted">
          {chatTime(message.createdAt)}
        </time>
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
          <p
            className={cx(
              "border px-3.5 py-2.5 break-words whitespace-pre-wrap [overflow-wrap:anywhere]",
              mine ? "rounded-[16px_4px_16px_16px] border-navy bg-navy text-white" : "rounded-[4px_16px_16px_16px] border-divider bg-surface",
              sending && "opacity-60",
              failed && "border-error bg-error-soft text-fg",
            )}
          >
            {message.content}
          </p>
          <span className="flex shrink-0 flex-col items-end text-[11px] leading-4 text-fg-muted">
            {sending ? (
              <span className="inline-flex items-center gap-0.5" role="status">
                <Clock size={11} aria-hidden />
                전송 중
              </span>
            ) : failed ? null : (
              <>
                {mine && unreadByOther && (
                  <span className="font-bold text-sub-strong" aria-label="상대가 아직 읽지 않음">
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
            <button type="button" onClick={onRetry} className="inline-flex items-center gap-0.5 font-semibold text-secondary hover:underline">
              <RotateCw size={12} aria-hidden />
              재전송
            </button>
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
