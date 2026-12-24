"use client";

import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { getUploadedFile } from "@/lib/api/upload";
import type { ChatAttachment } from "@/lib/chat/types";
import { cx } from "@/lib/format";

/**
 * 채팅 이미지 (STEP 16)
 *
 * 채팅 이미지는 비공개 파일이다. 메시지에는 파일 ID 만 있고, 보여 줄 때 GET /uploads/{id} 로
 * 참여자 확인을 거친 "짧게 유효한 주소(5분)"를 받는다. 이 주소는 메모리에만 잠깐 두고 저장하지 않는다.
 * - 같은 이미지를 여러 번 그려도 주소는 만료 전까지 한 번만 받는다 (모듈 캐시)
 * - 만료 등으로 이미지 로드가 실패하면 주소를 한 번 새로 받아 다시 그린다
 */
const cache = new Map<string, { url: string; expiresAt: number }>();
const inflight = new Map<string, Promise<string | null>>();
/** 만료 30초 전부터는 새로 받는다 */
const MARGIN_MS = 30_000;

function signedUrl(id: string, force = false): Promise<string | null> {
  const hit = cache.get(id);
  if (!force && hit && hit.expiresAt - MARGIN_MS > Date.now()) return Promise.resolve(hit.url);
  const running = inflight.get(id);
  if (running) return running;
  const p = getUploadedFile(id)
    .then((f) => {
      if (!f.url) return null;
      // 공개 이미지는 만료가 없다 (urlExpiresAt=null)
      cache.set(id, { url: f.url, expiresAt: f.urlExpiresAt ? new Date(f.urlExpiresAt).getTime() : Number.MAX_SAFE_INTEGER });
      return f.url;
    })
    .catch(() => null)
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

export function ChatImage({ attachment, localPreviewUrl, mine }: { attachment: ChatAttachment; localPreviewUrl?: string; mine: boolean }) {
  const [url, setUrl] = useState<string | null>(localPreviewUrl ?? null);
  const [failed, setFailed] = useState(false);
  const [refreshed, setRefreshed] = useState(false);

  useEffect(() => {
    if (localPreviewUrl) return; // 내가 방금 보낸 이미지는 내 브라우저 미리보기로 충분
    let alive = true;
    void signedUrl(attachment.id).then((u) => {
      if (!alive) return;
      if (u) setUrl(u);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [attachment.id, localPreviewUrl]);

  const onError = () => {
    if (refreshed || localPreviewUrl) return setFailed(true);
    setRefreshed(true);
    void signedUrl(attachment.id, true).then((u) => (u ? setUrl(u) : setFailed(true)));
  };

  // 가로세로 비율을 먼저 잡아 두어 이미지가 늦게 떠도 대화가 밀리지 않게 한다
  const ratio = attachment.width && attachment.height ? `${attachment.width} / ${attachment.height}` : "4 / 3";
  const frame = cx("block w-56 max-w-full overflow-hidden rounded-2xl border bg-gray-100 sm:w-64", mine ? "border-point/30" : "border-divider");

  if (failed) {
    return (
      <span className={cx(frame, "grid place-items-center text-caption text-fg-muted")} style={{ aspectRatio: ratio }} role="img" aria-label="이미지를 불러오지 못했어요">
        <span className="flex flex-col items-center gap-1">
          <ImageOff size={20} aria-hidden />
          이미지를 불러오지 못했어요
        </span>
      </span>
    );
  }
  if (!url) return <span className={cx(frame, "animate-pulse")} style={{ aspectRatio: ratio }} aria-label="이미지 불러오는 중" role="img" />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={frame} style={{ aspectRatio: ratio }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="채팅 사진" loading="lazy" onError={onError} className="size-full object-cover" />
    </a>
  );
}
