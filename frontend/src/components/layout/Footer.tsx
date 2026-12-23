import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { FOOTER_LINKS } from "@/lib/nav";
import { cx } from "@/lib/format";

/** 사이트맵 — 실제로 있는 페이지만 연결한다 */
const SITEMAP: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "재능 교환",
    links: [
      { href: "/talents", label: "재능 찾기" },
      { href: "/talents/new", label: "재능 등록" },
      { href: "/my/trades", label: "거래 관리" },
    ],
  },
  {
    title: "커뮤니티",
    links: [
      { href: "/community", label: "게시판" },
      { href: "/community/groups", label: "스터디 모임" },
      { href: "/community/challenges", label: "성장 챌린지" },
    ],
  },
  {
    title: "마이페이지",
    links: [
      { href: "/my", label: "대시보드" },
      { href: "/my/coin", label: "Time Coin" },
      { href: "/my/stats", label: "활동 통계" },
    ],
  },
];

/** 공통 푸터: 브랜드 문구 · 사이트맵 · 정책 링크 · 저작권 */
export function Footer() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="page-container pt-14 pb-10 md:pt-16">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <div className="col-span-2 md:col-span-1">
            <Logo href={null} size={28} />
            <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-fg-secondary">
              당신의 시간은 소중하고 가치 있다.
              <br />
              현금 대신 시간으로 재능을 나누는 플랫폼, TIMEMATE.
            </p>
            <p className="mt-3 text-body-sm font-semibold text-point-strong">1시간 = 1 Time Coin</p>
          </div>

          {SITEMAP.map((g) => (
            <nav key={g.title} aria-label={g.title}>
              <p className="text-body-sm font-bold text-fg">{g.title}</p>
              <ul className="mt-4 flex flex-col gap-2.5">
                {g.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="rounded-sm text-body-sm text-fg-muted transition-colors hover:text-fg">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-divider pt-6 md:flex-row md:items-center md:justify-between">
          <nav aria-label="정책 및 고객지원" className="flex flex-wrap gap-x-5 gap-y-2 text-body-sm">
            {FOOTER_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={cx("rounded-sm hover:text-fg", l.strong ? "font-bold text-fg" : "text-fg-secondary")}>
                {l.label}
              </Link>
            ))}
          </nav>
          <p className="text-caption font-normal text-fg-muted">© 2026 TimeMate. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
