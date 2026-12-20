"use client";

import { useEffect, useRef, useState } from "react";

/**
 * useAsync 와 같지만, refresh() 때 기존 화면을 지우지 않고 뒤에서 다시 받아 바꿔 끼운다 (실시간 갱신용).
 * - deps 가 바뀌거나 reload() 하면 처음처럼 loading=true
 * - refresh() 는 조용히 다시 받는다. 실패하면 기존 데이터를 그대로 두고 stale=true 로 알린다 (실패를 성공처럼 숨기지 않음)
 * - 요청마다 번호를 붙여, 늦게 도착한 이전 응답이 최신 화면을 덮어쓰지 않게 한다
 */
export function useRefreshable<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [nonce, setNonce] = useState(0);
  const key = `${JSON.stringify(deps)}#${nonce}`;
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown; stale?: boolean } | null>(null);
  const fnRef = useRef(fn);
  const keyRef = useRef(key);
  const seq = useRef(0);
  useEffect(() => {
    fnRef.current = fn;
    keyRef.current = key;
  });

  useEffect(() => {
    const id = ++seq.current;
    fnRef.current().then(
      (data) => id === seq.current && setState({ key, data }),
      (error: unknown) => id === seq.current && setState({ key, error }),
    );
  }, [key]);

  const refresh = () => {
    const id = ++seq.current;
    const k = keyRef.current;
    fnRef.current().then(
      (data) => id === seq.current && setState({ key: k, data }),
      (error: unknown) =>
        id === seq.current && setState((prev) => (prev?.key === k && prev.data !== undefined ? { ...prev, stale: true } : { key: k, error })),
    );
  };

  const current = state?.key === key ? state : null;
  return {
    data: current?.data,
    error: current?.error,
    stale: current?.stale ?? false,
    loading: current === null,
    reload: () => setNonce((n) => n + 1),
    refresh,
  };
}
