"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ImagePlus, SendHorizontal } from "lucide-react";
import { CHAT_MESSAGE_MAX, TYPING_THROTTLE_MS } from "@/lib/chat/policy";
import { UploadProgress } from "@/components/common";
import { uploadFile, UPLOAD_TYPES } from "@/lib/api/upload";
import { cx } from "@/lib/format";
import { useImageUpload } from "@/lib/useImageUpload";
import { sendMessage, sendTyping } from "@/store/chatStore";
import { toast } from "@/store/toastStore";

/** 서버 제한(10초 10건)과 같은 기준으로 화면에서도 먼저 막는다. 최종 판단은 서버 */
const CLIENT_LIMIT = 10;
const CLIENT_WINDOW_MS = 10_000;

/**
 * 메시지 입력
 * - Enter 전송, Shift+Enter 줄바꿈
 * - 한글 조합 중(IME)에는 Enter 로 전송하지 않는다 → 마지막 글자가 두 번 전송되는 문제 방지
 * - 1000자 제한, 공백만은 전송 불가
 * - 입력 중 이벤트는 3초에 한 번만 보내고, 멈추면 stop
 * - 이미지(STEP 16): 저장소에 직접 올리고 서버 검사가 끝난 뒤, 소켓으로는 파일 ID 만 보낸다 (파일 내용은 소켓으로 보내지 않음)
 */
export function ChatInput({ roomId, disabled, disabledReason, offline }: { roomId: number; disabled: boolean; disabledReason?: string; offline: boolean }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sentAt = useRef<number[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 보낼 이미지 원본 — 내 화면 미리보기용 (서버로 가는 것은 저장소 업로드뿐) */
  const pickedFile = useRef<File | null>(null);
  const up = useImageUpload("CHAT", (file, opts) => uploadFile("CHAT", file, { ...opts, chatRoomId: roomId }));

  const trimmed = text.trim();
  const over = text.length > CHAT_MESSAGE_MAX;
  const canSend = !disabled && trimmed.length > 0 && !over;

  // 방을 바꾸거나 화면을 떠나면 입력 중 표시를 끈다
  useEffect(
    () => () => {
      if (stopTimer.current) clearTimeout(stopTimer.current);
      if (lastTyping.current) sendTyping(roomId, false);
      lastTyping.current = 0;
    },
    [roomId],
  );

  // 내용에 맞춰 높이 조절 (최대 약 6줄)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight 에는 테두리(위아래 1px)가 빠져 있어 더해 준다. 최대 높이에 닿기 전에는 스크롤바를 숨긴다
    const full = el.scrollHeight + 2;
    el.style.height = `${Math.min(full, 160)}px`;
    el.style.overflowY = full > 160 ? "auto" : "hidden";
  }, [text]);

  const stopTyping = () => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    if (lastTyping.current) sendTyping(roomId, false);
    lastTyping.current = 0;
  };

  const onChange = (value: string) => {
    setText(value);
    if (disabled) return;
    if (!value.trim()) return stopTyping();
    const now = Date.now();
    if (now - lastTyping.current > TYPING_THROTTLE_MS) {
      lastTyping.current = now;
      sendTyping(roomId, true);
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, TYPING_THROTTLE_MS);
  };

  const submit = () => {
    if (!canSend) return;
    const now = Date.now();
    sentAt.current = sentAt.current.filter((t) => now - t < CLIENT_WINDOW_MS);
    if (sentAt.current.length >= CLIENT_LIMIT) {
      toast.error("메시지를 너무 빠르게 보내고 있어요. 잠시 후 다시 보내 주세요.");
      return;
    }
    sentAt.current.push(now);
    sendMessage(roomId, trimmed);
    setText("");
    stopTyping();
    ref.current?.focus();
  };

  /** 이미지 업로드가 끝나면(서버 검사 완료) 이미지 메시지로 보낸다 */
  const sendImage = (uploaded: Awaited<ReturnType<typeof uploadFile>> | null) => {
    if (!uploaded) return; // 실패·취소 — 안내와 다시 시도는 UploadProgress
    sendMessage(roomId, "", {
      attachment: { id: uploaded.id, width: uploaded.width, height: uploaded.height },
      localPreviewUrl: pickedFile.current ? URL.createObjectURL(pickedFile.current) : undefined,
    });
    up.reset();
  };
  const pickImage = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file || disabled) return;
    pickedFile.current = file;
    sendImage(await up.start(file));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    // 조합 중 Enter(keyCode 229 포함)는 글자 확정용 → 전송하지 않는다
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submit();
  };

  return (
    <form
      className="border-t border-divider bg-surface px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {disabled && disabledReason && <p className="mb-2 text-caption text-fg-muted">{disabledReason}</p>}
      {!disabled && offline && <p className="mb-2 text-caption text-warning">연결이 끊겨 있어요. 다시 연결되면 보낼 수 있어요.</p>}
      <UploadProgress state={up.state} onCancel={up.cancel} onRetry={() => void up.retry().then(sendImage)} className="mb-2" />
      <div className="flex items-end gap-2">
        <button
          type="button"
          disabled={disabled || offline || up.busy}
          onClick={() => fileRef.current?.click()}
          title="사진 보내기 (JPG·PNG·WEBP, 10MB 이하)"
          aria-label="사진 보내기"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-gray-100 hover:text-point disabled:cursor-not-allowed disabled:text-fg-disabled disabled:hover:bg-transparent"
        >
          <ImagePlus size={20} aria-hidden />
        </button>
        <input ref={fileRef} type="file" accept={UPLOAD_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void pickImage(e.target.files?.[0])} />
        <label className="sr-only" htmlFor={`chat-input-${roomId}`}>
          메시지 입력 (Enter 전송, Shift+Enter 줄바꿈)
        </label>
        <textarea
          id={`chat-input-${roomId}`}
          ref={ref}
          rows={1}
          value={text}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={stopTyping}
          placeholder={disabled ? "메시지를 보낼 수 없는 채팅방이에요" : "메시지를 입력하세요"}
          aria-describedby={`chat-count-${roomId}`}
          aria-invalid={over || undefined}
          className={cx(
            "max-h-40 min-h-11 flex-1 resize-none rounded-3xl border bg-gray-50 px-4.5 py-2.5 text-body leading-normal outline-none transition-colors",
            "focus-visible:border-point focus-visible:bg-surface disabled:bg-surface-muted disabled:text-fg-disabled",
            over ? "border-error" : "border-border",
          )}
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label="보내기"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-point text-white transition-colors hover:bg-point-hover disabled:bg-gray-200 disabled:text-fg-disabled"
        >
          <SendHorizontal size={18} aria-hidden />
        </button>
      </div>
      <p id={`chat-count-${roomId}`} className={cx("mt-1 text-right text-[11px]", over ? "font-semibold text-error" : "text-fg-muted", text.length < CHAT_MESSAGE_MAX * 0.8 && !over && "sr-only")}>
        {text.length.toLocaleString("ko-KR")} / {CHAT_MESSAGE_MAX.toLocaleString("ko-KR")}자{over ? " · 글자 수를 줄여 주세요" : ""}
      </p>
    </form>
  );
}
