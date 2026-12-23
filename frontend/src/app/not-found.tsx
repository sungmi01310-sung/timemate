import type { Metadata } from "next";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/common";

export const metadata: Metadata = { title: "페이지를 찾을 수 없어요" };

/** 없는 주소 · notFound() — 루트 레이아웃 안에서 그려진다 (헤더 없이 단독 화면) */
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="page-container flex h-16 items-center">
        <Logo />
      </header>
      <main className="page-container flex flex-1 flex-col items-center justify-center pb-24 text-center">
        <p className="text-brand-gradient text-[clamp(4.5rem,12vw,7.5rem)] leading-none font-bold tracking-tight" aria-hidden>
          404
        </p>
        <h1 className="mt-4 text-[clamp(1.5rem,3vw,2rem)] leading-tight font-bold tracking-tight">페이지를 찾을 수 없어요</h1>
        <p className="mt-3 max-w-md text-body-md text-fg-muted">주소가 바뀌었거나 삭제된 페이지일 수 있어요. 아래에서 다시 시작해 보세요.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Button href="/">홈으로</Button>
          <Button href="/talents" variant="outline">
            재능 찾기
          </Button>
        </div>
      </main>
    </div>
  );
}
