"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Coins, LayoutDashboard, LogOut, Menu, Settings, User } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Avatar, Button, Dropdown } from "@/components/common";
import { useAuthStore } from "@/store/authStore";
import { useWallet } from "@/store/walletStore";
import { NotificationBell } from "@/components/notification/NotificationBell";
import { useChatStore } from "@/store/chatStore";
import { toast } from "@/store/toastStore";
import { MAIN_NAV, isActive } from "@/lib/nav";
import { cx } from "@/lib/format";
import { PathnameBoundary } from "./PathnameBoundary";
import { MobileMenu } from "./MobileMenu";

/**
 * 공통 헤더 (화이트 · 반투명 블러).
 * - 맨 위에서는 경계선 없이 배경에 녹아들고, 스크롤하면 얇은 경계선이 생긴다.
 * - PC(lg 이상): 로고 · 메인 메뉴 · 코인 · 알림 · 프로필 드롭다운
 * - 태블릿/모바일: 로고 · 코인 · 알림 · 햄버거 메뉴(전체 메뉴 패널)
 * - 로그인 전: 로그인 / 회원가입 버튼
 */
export function Header() {
  return <PathnameBoundary>{(pathname) => <HeaderInner pathname={pathname} />}</PathnameBoundary>;
}

const iconBtn =
  "relative flex size-10 items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-gray-100 hover:text-fg";

/* 스크롤 여부 (외부 상태 구독 → effect 안 setState 없이) */
const subscribeScroll = (cb: () => void) => {
  window.addEventListener("scroll", cb, { passive: true });
  return () => window.removeEventListener("scroll", cb);
};
const useScrolled = () =>
  useSyncExternalStore(
    subscribeScroll,
    () => window.scrollY > 8,
    () => false,
  );

function HeaderInner({ pathname }: { pathname: string | null }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const logout = useAuthStore((s) => s.logout);
  const wallet = useWallet(user?.id);
  const chatUnread = useChatStore((s) => s.unreadTotal);
  const [mobileOpen, setMobileOpen] = useState(false);
  const scrolled = useScrolled();

  // 페이지가 바뀌면 모바일 메뉴 닫기 (렌더 중 상태 조정 패턴)
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  const handleLogout = async () => {
    try {
      await logout(); // POST /auth/logout → Redis 세션 삭제 + 쿠키 제거
      toast.info("로그아웃되었습니다.");
    } catch {
      toast.info("로그아웃되었습니다. (서버 응답 없음 — 이 기기의 로그인 정보만 정리했어요)");
    }
    router.push("/");
  };

  return (
    <header
      className={cx(
        "sticky top-0 z-50 h-(--header-h) border-b bg-white/85 text-fg backdrop-blur-xl backdrop-saturate-150 transition-[border-color,background-color] duration-300",
        scrolled ? "border-border" : "border-transparent",
      )}
    >
      <div className="page-container flex h-full items-center gap-12">
        <Logo size={30} />

        <nav aria-label="주요 메뉴" className="hidden gap-2 lg:flex">
          {MAIN_NAV.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-label={item.href === "/chat" && user && chatUnread > 0 ? `${item.label}, 안 읽은 메시지 ${chatUnread}개` : undefined}
                className={cx(
                  "group relative rounded-sm px-3 py-2 text-[15px] font-semibold tracking-[-0.01em] transition-colors",
                  active ? "text-fg" : "text-fg-muted hover:text-fg",
                )}
              >
                {item.label}
                {item.href === "/chat" && user && chatUnread > 0 && <UnreadDot count={chatUnread} />}
                <span
                  aria-hidden
                  className={cx(
                    "absolute inset-x-3 -bottom-0.5 h-0.5 origin-left rounded-full bg-point transition-transform duration-300 ease-out",
                    active ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100",
                  )}
                />
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1.5">
          {user ? (
            <>
              {/* 서버 지갑(GET /wallet/me) 값만 표시. 불러오기 전·실패 시 숫자를 지어내지 않는다 */}
              <Link
                href="/my/coin"
                aria-label={wallet.ready ? `보유 코인 ${wallet.balance} TC (사용 가능 ${wallet.available} TC)` : "Time Coin 지갑"}
                className="mr-1 inline-flex h-9 items-center gap-1.5 rounded-full bg-point-soft px-3 font-bold text-point-strong transition-colors hover:bg-[#e0e9fd]"
              >
                <Coins size={16} aria-hidden />
                {wallet.ready ? (
                  <>
                    {wallet.balance}
                    <span className="text-caption text-fg-secondary">TC</span>
                  </>
                ) : (
                  <span className="text-caption font-semibold text-fg-muted">{wallet.error ? "–" : "…"}</span>
                )}
              </Link>

              <NotificationBell />

              <div className="hidden lg:block">
                <Dropdown
                  triggerLabel="내 계정 메뉴"
                  triggerClassName="flex rounded-full p-0.5 transition-opacity hover:opacity-85"
                  trigger={<Avatar name={user.nickname} src={user.avatarUrl} size={34} className="ring-1 ring-border" />}
                  header={
                    <div className="flex flex-col">
                      <strong>{user.nickname}</strong>
                      {user.email && <span className="text-caption font-normal text-fg-muted">{user.email}</span>}
                    </div>
                  }
                  items={[
                    { label: "대시보드", href: "/my", icon: <LayoutDashboard size={16} /> },
                    { label: "프로필 관리", href: "/my/profile", icon: <User size={16} /> },
                    { label: "계정 설정", href: "/my/settings", icon: <Settings size={16} /> },
                    { type: "divider" },
                    { label: "로그아웃", onSelect: () => void handleLogout(), icon: <LogOut size={16} /> },
                  ]}
                />
              </div>
            </>
          ) : status === "loading" || status === "unavailable" ? (
            <span className="hidden h-9 w-36 animate-pulse rounded-full bg-gray-100 md:block" aria-hidden />
          ) : (
            <div className="hidden items-center gap-1.5 md:flex">
              <Link href="/login" className="rounded-sm px-3 py-2 text-body-sm font-semibold text-fg-secondary hover:text-fg">
                로그인
              </Link>
              <Button href="/signup" variant="primary" size="sm" className="rounded-full px-4">
                회원가입
              </Button>
            </div>
          )}

          <button
            type="button"
            aria-label="전체 메뉴 열기"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
            className={cx(iconBtn, "lg:hidden")}
          >
            <Menu size={22} />
          </button>
        </div>
      </div>

      <MobileMenu open={mobileOpen} onClose={() => setMobileOpen(false)} pathname={pathname} onLogout={() => void handleLogout()} />
    </header>
  );
}

/** 채팅 안 읽은 수 배지 (서버 집계값) */
export function UnreadDot({ count, className }: { count: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "absolute -top-0.5 -right-1 min-w-[18px] rounded-full border-2 border-white bg-error px-1 text-center text-[10px] leading-[14px] font-bold text-white",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
