"use client";

import Link from "next/link";
import { PencilLine } from "lucide-react";
import { Avatar } from "@/components/common";
import { useAuthStore } from "@/store/authStore";
import { useWallet } from "@/store/walletStore";
import { MY_NAV, MY_NAV_GROUPS, isActive } from "@/lib/nav";
import { cx } from "@/lib/format";
import { PathnameBoundary } from "./PathnameBoundary";

/**
 * 마이페이지 워크스페이스 메뉴 (디자인 리뉴얼 STEP 9)
 * - PC(lg↑): 왼쪽 고정 사이드바 — 프로필 카드(사용 가능 코인은 서버 지갑 값) + 묶음별 세로 메뉴
 * - 그 이하: 작은 프로필 줄 + 가로 스크롤 칩 메뉴
 * 라우팅은 기존 그대로. 메뉴 표시는 화면 정리일 뿐 — 접근 권한은 서버(JWT)가 판단한다.
 */
export function Sidebar() {
  return <PathnameBoundary>{(pathname) => <SidebarInner pathname={pathname} />}</PathnameBoundary>;
}

function SidebarInner({ pathname }: { pathname: string | null }) {
  const user = useAuthStore((s) => s.user);
  const wallet = useWallet(user?.id);
  const onProfile = isActive(pathname, "/my/profile");
  const active = (href: string) => isActive(pathname, href, href === "/my");

  return (
    <aside aria-label="마이페이지 메뉴" className="lg:sticky lg:top-[calc(var(--header-h)+24px)]">
      {user && (
        <div className="mb-3 flex items-center gap-3 lg:mb-4 lg:flex-col lg:items-stretch lg:gap-4 lg:rounded-2xl lg:bg-[linear-gradient(135deg,#2347c2,#3867ed_55%,#5aa6f0)] lg:p-5 lg:text-white">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar name={user.nickname} src={user.avatarUrl} size={44} />
            <div className="flex min-w-0 flex-col">
              <strong className="truncate">{user.nickname}</strong>
              <span className="truncate text-caption text-fg-muted lg:text-white/75">{user.bio || "한 줄 소개를 남겨 보세요"}</span>
            </div>
          </div>
          {wallet.ready && (
            <Link href="/my/coin" className="hidden items-center justify-between rounded-xl bg-white/15 px-3.5 py-2.5 transition-colors hover:bg-white/25 lg:flex">
              <span className="text-caption text-white/80">사용 가능</span>
              <span className="text-body-md font-bold">{wallet.available} TC</span>
            </Link>
          )}
          <Link
            href="/my/profile"
            aria-current={onProfile ? "page" : undefined}
            className={cx(
              "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-caption font-semibold transition-colors lg:hidden",
              onProfile ? "border-transparent bg-point text-white" : "border-divider text-fg-secondary hover:bg-gray-100 hover:text-fg",
            )}
          >
            <PencilLine size={14} aria-hidden />
            프로필 수정
          </Link>
        </div>
      )}

      {/* 모바일·태블릿: 가로 칩 */}
      <nav aria-label="마이페이지" className="-mx-(--gutter) flex gap-1.5 overflow-x-auto px-(--gutter) [scrollbar-width:none] lg:hidden">
        {MY_NAV.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={active(href) ? "page" : undefined}
            className={cx(
              "shrink-0 rounded-full border px-3.5 py-2 text-[14px] font-medium whitespace-nowrap transition-colors",
              active(href) ? "border-transparent bg-tab-active text-white" : "border-divider bg-surface text-fg-secondary hover:text-fg",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>

      {/* PC: 묶음별 세로 메뉴 */}
      <nav aria-label="마이페이지" className="hidden flex-col gap-5 rounded-2xl bg-surface p-3 lg:flex">
        {MY_NAV_GROUPS.map((g) => (
          <div key={g.title}>
            <p className="px-3 pt-1 pb-1.5 text-[11px] font-bold tracking-[0.08em] text-fg-muted">{g.title}</p>
            <ul className="flex flex-col gap-0.5">
              {MY_NAV.filter((n) => g.hrefs.includes(n.href)).map(({ href, label, icon: Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active(href) ? "page" : undefined}
                    className={cx(
                      "relative flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-body-md font-medium transition-colors",
                      active(href)
                        ? "bg-point-soft font-semibold text-point-strong before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-point"
                        : "text-fg-secondary hover:bg-gray-100 hover:text-fg",
                    )}
                  >
                    <Icon size={18} aria-hidden />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
