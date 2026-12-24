"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { checkUploadFile, isUploadCancelled, type FilePurpose, type UploadOptions, type UploadPhase } from "@/lib/api/upload";

/**
 * 이미지 업로드 화면 상태 (STEP 16)
 *
 * idle → preparing(업로드 준비) → uploading(진행률) → verifying(서버 검사·변환) → done
 *                                       ↘ error(용량 초과·형식 오류·실패) → retry 로 같은 파일 다시 / cancel 로 중단
 *
 * - 미리보기는 브라우저 안의 object URL 로만 만든다 (서버에 올라가기 전, 외부로 나가지 않음). 끝나면 해제한다.
 * - task 는 실제 업로드 + 사용처 연결 함수 (예: uploadPostImage). 성공 화면은 task 가 끝난 뒤에만 보인다.
 */
export type UploadStatus = "idle" | UploadPhase | "error";

export interface UploadState {
  status: UploadStatus;
  /** 0~100 */
  progress: number;
  error: string | null;
  /** 형식·용량 오류는 같은 파일로 다시 시도해도 소용없다 → 재시도 버튼 대신 다른 파일 선택 안내 */
  retryable: boolean;
  previewUrl: string | null;
  fileName: string | null;
}

const IDLE: UploadState = { status: "idle", progress: 0, error: null, retryable: false, previewUrl: null, fileName: null };

export function useImageUpload<T>(purpose: FilePurpose, task: (file: File, opts: UploadOptions) => Promise<T>) {
  const [state, setState] = useState<UploadState>(IDLE);
  const controller = useRef<AbortController | null>(null);
  const lastFile = useRef<File | null>(null);
  const preview = useRef<string | null>(null);
  const taskRef = useRef(task);
  useEffect(() => {
    taskRef.current = task;
  });

  const setPreview = (file: File | null) => {
    if (preview.current) URL.revokeObjectURL(preview.current);
    preview.current = file ? URL.createObjectURL(file) : null;
    return preview.current;
  };

  useEffect(
    () => () => {
      controller.current?.abort();
      if (preview.current) URL.revokeObjectURL(preview.current);
    },
    [],
  );

  /** 업로드 실행 — 성공하면 task 결과, 실패·취소면 null */
  const start = useCallback(
    async (file: File): Promise<T | null> => {
      controller.current?.abort();
      lastFile.current = file;
      const previewUrl = setPreview(file);
      const pre = checkUploadFile(file, purpose);
      if (pre) {
        setState({ ...IDLE, status: "error", error: pre, retryable: false, previewUrl, fileName: file.name });
        return null;
      }
      const ac = new AbortController();
      controller.current = ac;
      setState({ ...IDLE, status: "preparing", previewUrl, fileName: file.name });
      try {
        const result = await taskRef.current(file, {
          signal: ac.signal,
          onPhase: (status) => !ac.signal.aborted && setState((s) => ({ ...s, status })),
          onProgress: (ratio) => !ac.signal.aborted && setState((s) => ({ ...s, progress: Math.round(ratio * 100) })),
        });
        if (ac.signal.aborted) return null;
        setState((s) => ({ ...s, status: "done", progress: 100 }));
        return result;
      } catch (e) {
        if (ac.signal.aborted || isUploadCancelled(e)) {
          setState(IDLE);
          setPreview(null);
          return null;
        }
        const permanent = e instanceof ApiError && ["UNSUPPORTED_FILE_TYPE", "FILE_TOO_LARGE", "INVALID_IMAGE", "IMAGE_DIMENSION_INVALID"].includes(e.code ?? "");
        const message = e instanceof ApiError ? e.message : "이미지를 올리지 못했어요.";
        setState((s) => ({ ...s, status: "error", error: message, retryable: !permanent }));
        return null;
      } finally {
        if (controller.current === ac) controller.current = null;
      }
    },
    [purpose],
  );

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setPreview(null);
    setState(IDLE);
  }, []);

  const retry = useCallback(() => (lastFile.current ? start(lastFile.current) : Promise.resolve(null)), [start]);

  /** 화면 초기화 (업로드 결과를 다른 곳에 반영한 뒤) */
  const reset = useCallback(() => {
    setPreview(null);
    setState(IDLE);
  }, []);

  const busy = state.status === "preparing" || state.status === "uploading" || state.status === "verifying";
  return { state, busy, start, cancel, retry, reset };
}
