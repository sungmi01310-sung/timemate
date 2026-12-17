import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { AuthBrandPanel } from "@/components/auth/AuthBrandPanel";
import { FOOTER_LINKS } from "@/lib/nav";

/**
 * 계정 영역 레이아웃 (로그인 · 회원가입 · 비밀번호 찾기/재설정 · 신규 회원 온보딩)
 * - PC(lg): 좌측 브랜드 영역 1 : 우측 폼 1
 * - 태블릿(md): 브랜드 영역 축소 (5 : 7)
 * - 모바일: 단일 컬럼, 상단에 로고
 */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-cols-1 bg-surface md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <AuthBrandPanel />

      <div className="flex min-w-0 flex-col">
        <header className="flex h-(--header-h) items-center px-(--gutter) md:hidden">
          <Logo href="/" size={30} />
        </header>

        <main className="flex flex-1 flex-col items-center justify-center px-(--gutter) py-8 md:py-12">
          <div className="w-full max-w-[440px]">{children}</div>
        </main>

        <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-(--gutter) pb-6 text-caption text-fg-muted md:justify-end md:px-10">
          {FOOTER_LINKS.slice(1).map((l) => (
            <Link key={l.href} href={l.href} className="hover:text-fg">
              {l.label}
            </Link>
          ))}
          <span>© 2026 TimeMate</span>
        </footer>
      </div>
    </div>
  );
}
