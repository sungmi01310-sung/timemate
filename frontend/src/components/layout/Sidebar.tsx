"use client";

import Link from "next/link";
import { PencilLine } from "lucide-react";
import { Avatar } from "@/components/common";
import { useAuthStore } from "@/store/authStore";
import { MY_NAV, isActive } from "@/lib/nav";
import { cx } from "@/lib/format";
import { PathnameBoundary } from "./PathnameBoundary";

/**
 * 마이페이지 메뉴 (STEP 10)
 * - PC(lg↑): 왼쪽 고정 사이드바 — 위쪽에 프로필(이미지·닉네임·한 줄 소개·프로필 수정)
 * - 그 이하: 작은 프로필 줄 + 가로 스크롤 칩 메뉴
 * 메뉴 표시는 화면 정리일 뿐 — 접근 권한은 서버(JWT)가 판단한다.
 */
export function Sidebar() {
  return <PathnameBoundary>{(pathname) => <SidebarInner pathname={pathname} />}</PathnameBoundary>;
}

function SidebarInner({ pathname }: { pathname: string | null }) {
  const user = useAuthStore((s) => s.user);
  const onProfile = isActive(pathname, "/my/profile");
  return (
    <aside aria-label="마이페이지 메뉴" className="lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:rounded-lg lg:border lg:border-divider lg:bg-surface lg:p-3">
      {user && (
        <div className="mb-3 flex items-center gap-3 lg:mb-2 lg:flex-col lg:items-stretch lg:gap-3 lg:border-b lg:border-divider lg:px-2 lg:pt-3 lg:pb-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar name={user.nickname} src={user.avatarUrl} size={44} />
            <div className="flex min-w-0 flex-col">
              <strong className="truncate">{user.nickname}</strong>
              <span className="truncate text-caption text-fg-muted">{user.bio || "한 줄 소개를 남겨 보세요"}</span>
            </div>
          </div>
          <Link
            href="/my/profile"
            aria-current={onProfile ? "page" : undefined}
            className={cx(
              "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-caption font-semibold transition-colors lg:rounded-sm lg:py-2",
              onProfile ? "border-navy bg-navy text-white" : "border-divider text-fg-secondary hover:bg-gray-100 hover:text-fg",
            )}
          >
            <PencilLine size={14} aria-hidden />
            프로필 수정
          </Link>
        </div>
      )}
      <nav className="-mx-(--gutter) flex gap-1.5 overflow-x-auto px-(--gutter) [scrollbar-width:none] lg:mx-0 lg:flex-col lg:gap-0.5 lg:px-0">
        {MY_NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href, href === "/my");
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex shrink-0 items-center gap-2.5 font-medium whitespace-nowrap transition-colors",
                // 모바일: 칩 형태 / PC: 세로 메뉴
                "rounded-full border px-3.5 py-2 text-[14px] lg:rounded-sm lg:border-0 lg:px-3 lg:py-2.5 lg:text-body-md",
                active
                  ? "border-navy bg-navy text-white"
                  : "border-divider bg-surface text-fg-secondary hover:bg-gray-100 hover:text-fg",
              )}
            >
              <Icon size={18} className="hidden lg:block" aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
