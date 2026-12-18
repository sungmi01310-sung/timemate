"use client";

import Link from "next/link";
import { MOBILE_NAV, isActive } from "@/lib/nav";
import { cx } from "@/lib/format";
import { PathnameBoundary } from "./PathnameBoundary";
import { useChatStore } from "@/store/chatStore";
import { useAuthStore } from "@/store/authStore";

/** 태블릿·모바일 하단 탭 네비게이션 (lg 미만에서만 보임) */
export function Navigation() {
  return <PathnameBoundary>{(pathname) => <NavigationInner pathname={pathname} />}</PathnameBoundary>;
}

function NavigationInner({ pathname }: { pathname: string | null }) {
  const chatUnread = useChatStore((s) => s.unreadTotal);
  const loggedIn = useAuthStore((s) => s.isLoggedIn);
  return (
    <nav
      aria-label="하단 메뉴"
      className="fixed inset-x-0 bottom-0 z-60 grid h-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))] grid-cols-5 border-t border-divider bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden max-md:[body:has([data-chat-room])_&]:hidden"
    >
      {MOBILE_NAV.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            aria-label={href === "/chat" && loggedIn && chatUnread > 0 ? `${label}, 안 읽은 메시지 ${chatUnread}개` : undefined}
            className={cx("flex flex-col items-center justify-center gap-[3px] text-[11px] font-semibold", active ? "text-navy" : "text-gray-500")}
          >
            <span className="relative">
              <Icon size={22} strokeWidth={active ? 2.4 : 1.8} />
              {href === "/chat" && loggedIn && chatUnread > 0 && (
                <span aria-hidden className="absolute -top-1.5 -right-2.5 min-w-4 rounded-full border-2 border-surface bg-error px-1 text-center text-[9px] leading-3 font-bold text-white">
                  {chatUnread > 99 ? "99+" : chatUnread}
                </span>
              )}
            </span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
