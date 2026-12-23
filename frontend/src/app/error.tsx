"use client";

import { useEffect } from "react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/common";

/** 화면을 그리다 예상치 못한 오류가 났을 때 — Next 기본 영어 화면 대신 보여 준다 */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="page-container flex h-16 items-center">
        <Logo />
      </header>
      <main className="page-container flex flex-1 flex-col items-center justify-center pb-24 text-center">
        <h1 className="text-page-title">화면을 불러오지 못했어요</h1>
        <p className="mt-3 max-w-md text-body-md text-fg-muted">일시적인 문제일 수 있어요. 다시 시도해도 계속되면 잠시 뒤에 이용해 주세요.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Button onClick={() => retry()}>다시 시도</Button>
          <Button href="/" variant="outline">
            홈으로
          </Button>
        </div>
      </main>
    </div>
  );
}
