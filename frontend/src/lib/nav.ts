import {
  ChartNoAxesColumn,
  Bookmark,
  CalendarDays,
  Coins,
  FileText,
  Home,
  LayoutDashboard,
  MessageCircle,
  ReceiptText,
  Search,
  Settings,
  Sparkles,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** 이 경로로 시작하면 활성화 */
  match?: string;
}

/** 헤더 메인 메뉴 (PC) */
export const MAIN_NAV: NavItem[] = [
  { href: "/talents", label: "재능 찾기", icon: Search },
  { href: "/community", label: "커뮤니티", icon: Users },
  { href: "/chat", label: "채팅", icon: MessageCircle },
  { href: "/my", label: "마이페이지", icon: User },
];

/** 하단 탭 (모바일) */
export const MOBILE_NAV: NavItem[] = [
  { href: "/", label: "홈", icon: Home },
  { href: "/talents", label: "재능", icon: Search },
  { href: "/community", label: "커뮤니티", icon: Users },
  { href: "/chat", label: "채팅", icon: MessageCircle },
  { href: "/my", label: "MY", icon: User },
];

/**
 * 마이페이지 사이드바 (STEP 10) — /my 가 대시보드.
 * 메뉴를 숨기는 것은 화면 정리일 뿐이고, 접근 권한은 서버가 JWT 로 판단한다 ((service) 그룹 + API 가드).
 */
export const MY_NAV: NavItem[] = [
  { href: "/my", label: "대시보드", icon: LayoutDashboard },
  { href: "/my/profile", label: "내 프로필", icon: User },
  { href: "/my/talents", label: "내 재능 관리", icon: Sparkles },
  { href: "/my/calendar", label: "캘린더", icon: CalendarDays },
  { href: "/my/trades", label: "거래 관리", icon: ReceiptText },
  { href: "/my/coin", label: "Time Coin", icon: Coins },
  { href: "/my/stats", label: "활동 통계", icon: ChartNoAxesColumn },
  { href: "/my/community", label: "내 커뮤니티 활동", icon: FileText },
  { href: "/my/bookmarks", label: "저장한 콘텐츠", icon: Bookmark },
  { href: "/my/settings", label: "설정", icon: Settings },
];

/** 마이페이지 사이드바 묶음 (PC 워크스페이스) — MY_NAV 의 href 로 나눈다 */
export const MY_NAV_GROUPS: { title: string; hrefs: string[] }[] = [
  { title: "워크스페이스", hrefs: ["/my", "/my/profile", "/my/talents", "/my/calendar"] },
  { title: "거래 · 코인", hrefs: ["/my/trades", "/my/coin", "/my/stats"] },
  { title: "커뮤니티", hrefs: ["/my/community", "/my/bookmarks"] },
  { title: "계정", hrefs: ["/my/settings"] },
];

/** 푸터 정책·고객지원 링크 */
export const FOOTER_LINKS = [
  { href: "/onboarding", label: "서비스 소개" },
  { href: "/terms", label: "이용약관" },
  { href: "/privacy", label: "개인정보처리방침", strong: true },
  { href: "/support", label: "고객센터" },
];

export function isActive(pathname: string | null, href: string, exact = false) {
  if (!pathname) return false;
  if (href === "/" || exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
