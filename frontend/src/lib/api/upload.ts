/**
 * 파일 업로드 (STEP 16)
 *
 * 흐름 — 파일은 API 서버를 거치지 않고 저장소로 바로 올라간다.
 *   1) POST /uploads/presigned-url  : 용도·파일명·형식·크기를 보내고 업로드 주소(폼 필드 포함)와 fileId 를 받는다
 *   2) 저장소에 multipart POST       : 서버가 준 필드를 먼저, 파일은 마지막 "file" 필드로 (진행률 표시를 위해 XHR)
 *   3) POST /uploads/{id}/complete   : 서버가 이미지 형식·크기를 다시 검사하고 WEBP 로 변환한 뒤 VERIFIED 로 바꾼다
 *   4) 사용처 API 에 fileId 만 보낸다 (프로필·재능·게시글·채팅)
 *
 * - 업로드 주소(Presigned URL)는 5분짜리 임시 주소다. 저장하지 않는다.
 * - 저장소 요청에는 쿠키를 보내지 않는다(withCredentials=false) — 주소 자체의 서명으로 인증된다.
 * - 취소(AbortSignal) 시 진행 중 요청을 끊고, 이미 만든 업로드는 DELETE 로 정리한다.
 */
import { ApiError, apiFetch, type ApiResponse } from "./client";

export type FilePurpose = "PROFILE" | "TALENT" | "COMMUNITY" | "GROUP" | "CHALLENGE" | "CHAT";

/** 업로드 진행 단계 — 화면 상태 표시용 */
export type UploadPhase = "preparing" | "uploading" | "verifying" | "done";

export interface UploadedFile {
  id: string;
  purpose: FilePurpose;
  status: "PENDING" | "UPLOADED" | "VERIFIED" | "FAILED" | "DELETED";
  /** 공개 이미지는 고정 주소, 채팅 이미지는 짧게 유효한 서명 주소 */
  url: string | null;
  urlExpiresAt: string | null;
  mimeType: string | null;
  size: number | null;
  width: number | null;
  height: number | null;
}

interface PresignedUpload {
  fileId: string;
  purpose: FilePurpose;
  upload: { method: "POST"; url: string; fields: Record<string, string> };
  maxBytes: number;
  expiresAt: string;
}

/** 화면에서 먼저 거르는 기준 — 서버가 같은 기준으로 다시 검사한다 */
export const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const UPLOAD_MAX_BYTES: Record<FilePurpose, number> = {
  PROFILE: 5 * 1024 * 1024,
  TALENT: 5 * 1024 * 1024,
  COMMUNITY: 5 * 1024 * 1024,
  GROUP: 5 * 1024 * 1024,
  CHALLENGE: 5 * 1024 * 1024,
  CHAT: 10 * 1024 * 1024,
};

/** 선택한 파일 사전 검사 — 문제가 있으면 안내 문구, 없으면 null */
export function checkUploadFile(file: File, purpose: FilePurpose): string | null {
  if (!(UPLOAD_TYPES as readonly string[]).includes(file.type)) return "JPG, PNG, WEBP 이미지만 올릴 수 있어요.";
  const max = UPLOAD_MAX_BYTES[purpose];
  if (file.size > max) return `이미지는 ${Math.round(max / 1024 / 1024)}MB 이하만 올릴 수 있어요.`;
  if (file.size === 0) return "빈 파일은 올릴 수 없어요.";
  return null;
}

export interface UploadOptions {
  chatRoomId?: number;
  signal?: AbortSignal;
  onPhase?: (phase: UploadPhase) => void;
  /** 0~1 */
  onProgress?: (ratio: number) => void;
}

const abortError = () => new ApiError(0, "업로드를 취소했어요.", "UPLOAD_CANCELLED");

/** 저장소로 직접 전송 (XHR — fetch 는 업로드 진행률을 주지 않는다) */
function postToStorage(target: PresignedUpload["upload"], file: File, signal: AbortSignal | undefined, onProgress?: (ratio: number) => void) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const form = new FormData();
    for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
    form.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", target.url);
    xhr.withCredentials = false;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.min(1, e.loaded / e.total));
    };
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const done = (fn: () => void) => {
      signal?.removeEventListener("abort", onAbort);
      fn();
    };
    xhr.onload = () =>
      done(() => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        // 저장소 오류 원문(S3 XML 등)은 보여 주지 않는다
        if (xhr.status === 413 || (xhr.status === 400 && /EntityTooLarge/.test(xhr.responseText))) return reject(new ApiError(413, "파일이 너무 커요.", "FILE_TOO_LARGE"));
        if (xhr.status === 403) return reject(new ApiError(403, "업로드 시간이 지났어요. 다시 시도해 주세요.", "UPLOAD_EXPIRED", true));
        reject(new ApiError(xhr.status, "파일을 올리지 못했어요. 다시 시도해 주세요.", "UPLOAD_FAILED", true));
      });
    xhr.onerror = () => done(() => reject(new ApiError(0, "저장소에 연결하지 못했어요. 다시 시도해 주세요.", "UPLOAD_FAILED", true)));
    xhr.onabort = () => done(() => reject(abortError()));
    xhr.send(form);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 완료 확인 — 저장소 일시 오류(503)·처리 중(409)이면 짧게 몇 번 다시 묻는다 */
async function complete(fileId: string, signal?: AbortSignal) {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await apiFetch<ApiResponse<UploadedFile>>(`/uploads/${fileId}/complete`, { method: "POST", signal })).data;
    } catch (e) {
      if (signal?.aborted) throw abortError();
      if (attempt >= 3 || !(e instanceof ApiError) || !e.retryable) throw e;
      await sleep(700 * attempt);
    }
  }
}

/** 업로드 정리 — 실패·취소한 업로드를 지운다 (실패해도 서버 정리 작업이 나중에 지운다) */
export const discardUpload = (fileId: string) => apiFetch(`/uploads/${fileId}`, { method: "DELETE" }).catch(() => undefined);

/** 이미지 1장 업로드 → 검증 완료된 파일 정보 */
export async function uploadFile(purpose: FilePurpose, file: File, opts: UploadOptions = {}): Promise<UploadedFile> {
  const { signal, onPhase, onProgress } = opts;
  const pre = checkUploadFile(file, purpose);
  if (pre) throw new ApiError(400, pre, file.size > UPLOAD_MAX_BYTES[purpose] ? "FILE_TOO_LARGE" : "UNSUPPORTED_FILE_TYPE");

  onPhase?.("preparing");
  const { data: presigned } = await apiFetch<ApiResponse<PresignedUpload>>("/uploads/presigned-url", {
    method: "POST",
    signal,
    body: JSON.stringify({ purpose, fileName: file.name || "image", contentType: file.type, size: file.size, chatRoomId: opts.chatRoomId }),
  });
  try {
    onPhase?.("uploading");
    onProgress?.(0);
    await postToStorage(presigned.upload, file, signal, onProgress);
    onPhase?.("verifying");
    const result = await complete(presigned.fileId, signal);
    onPhase?.("done");
    return result;
  } catch (e) {
    void discardUpload(presigned.fileId);
    if (signal?.aborted) throw abortError();
    throw e;
  }
}

/** 파일 정보 (채팅 이미지는 매번 새 서명 주소) */
export const getUploadedFile = async (fileId: string) => (await apiFetch<ApiResponse<UploadedFile>>(`/uploads/${fileId}`)).data;

export const isUploadCancelled = (e: unknown) => e instanceof ApiError && e.code === "UPLOAD_CANCELLED";
