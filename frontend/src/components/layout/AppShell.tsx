"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { cx } from "@/lib/format";
import { ErrorState, Spinner } from "@/components/common";
import { Header } from "./Header";
import { Navigation } from "./Navigation";
import { Footer } from "./Footer";

/**
 * 서비스 공통 틀: Header + 본문 + Footer + (모바일) 하단 탭.
 * - requireAuth(기본 true): 세션 확인(/auth/me) 후 비회원이면 /login?next=현재경로 로 이동
 *   서버에 연결하지 못하면(unavailable) 로그인 화면으로 보내지 않고 연결 오류와 다시 시도 버튼을 보여 준다
 *   ※ 화면 가드는 UX 용이고, 실제 데이터 보호는 NestJS JwtAuthGuard 가 담당한다.
 * - flush: 본문 상단 여백 제거 (메인 히어로처럼 헤더에 바로 붙는 전체 폭 섹션용)
 * - fill: 화면 높이를 꽉 채우는 앱형 화면(채팅). 푸터 없음, 본문이 남은 높이를 차지하고 내부에서만 스크롤
 *   모바일에서 채팅방을 열면(data-chat-room) 하단 탭을 숨겨 입력창 공간을 확보한다.
 */
export function AppShell({
  children,
  requireAuth = true,
  flush = false,
  fill = false,
}: {
  children: ReactNode;
  requireAuth?: boolean;
  flush?: boolean;
  fill?: boolean;
}) {
  const status = useAuthStore((s) => s.status);
  const byUser = useAuthStore((s) => s.signedOutByUser);
  const router = useRouter();
  const blocked = requireAuth && status !== "authenticated";

  useEffect(() => {
    if (!requireAuth || status !== "guest") return;
    // 직접 로그아웃·탈퇴한 경우엔 로그인 화면이 아니라 홈으로
    if (byUser) return router.replace("/");
    const next = window.location.pathname + window.location.search;
    router.replace(`/login?next=${encodeURIComponent(next)}`);
  }, [requireAuth, status, byUser, router]);

  return (
    // 하단 탭이 있는 lg 미만에서는 그 높이만큼 아래 여백 확보
    <div
      className={cx(
        "flex flex-col pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))] lg:pb-0",
        fill ? "h-dvh overflow-hidden max-md:has-[[data-chat-room]]:pb-0" : "min-h-dvh",
      )}
    >
      <Header />
      {/* 페이지 상·하단 간격 통일 */}
      <main className={cx("flex-1", fill ? "flex min-h-0 flex-col" : flush ? "pb-0" : "pt-6 pb-16 md:pt-8 lg:pt-10")}>
        {blocked && status === "unavailable" ? (
          <div className="mx-auto max-w-lg px-4 py-16">
            <ErrorState
              title="서버에 연결할 수 없어요"
              description="네트워크 상태를 확인한 뒤 다시 시도해 주세요. 로그인 정보는 그대로 유지돼요."
              onRetry={() => void useAuthStore.getState().restore()}
            />
          </div>
        ) : blocked ? (
          <div className="flex justify-center py-24 text-fg-muted">
            <Spinner size={28} label="로그인 상태를 확인하고 있어요" />
          </div>
        ) : (
          children
        )}
      </main>
      {!fill && <Footer />}
      <Navigation />
    </div>
  );
}
