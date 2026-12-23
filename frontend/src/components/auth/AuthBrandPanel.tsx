import { Logo } from "@/components/brand/Logo";
import { TimeOrbit } from "@/components/home/TimeOrbit";

/**
 * 인증 화면 좌측 브랜드 영역 (PC·태블릿)
 * 블루 그라데이션 면 위에 "서로를 도는 시간" 3D 오브젝트(메인과 같은 TimeOrbit)를 크게 두고,
 * 아래에 슬로건. 실제 수치가 없으므로 성과 숫자는 넣지 않는다.
 */
export function AuthBrandPanel() {
  return (
    <aside
      aria-label="TIMEMATE 소개"
      className="relative hidden overflow-hidden bg-[linear-gradient(160deg,#2347c2_0%,#3867ed_46%,#5aa6f0_100%)] text-white md:flex md:flex-col"
    >
      {/* 빛 번짐 */}
      <span aria-hidden className="pointer-events-none absolute -top-48 -right-40 size-[620px] rounded-full bg-[#8fd3f8]/35 blur-[130px]" />
      <span aria-hidden className="pointer-events-none absolute -bottom-56 -left-40 size-[560px] rounded-full bg-[#1b36a0]/50 blur-[120px]" />
      {/* 시간 눈금 패턴 */}
      <svg aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-[0.07]" preserveAspectRatio="none">
        <defs>
          <pattern id="auth-grid" width="56" height="56" patternUnits="userSpaceOnUse">
            <path d="M56 0H0V56" fill="none" stroke="white" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#auth-grid)" />
      </svg>

      <div className="relative z-10 flex flex-1 flex-col px-8 py-8 lg:px-14 lg:py-12">
        <Logo href="/" inverse size={32} />

        <div className="relative my-auto flex flex-col py-8">
          <TimeOrbit className="relative mx-auto w-[min(100%,340px)] intro lg:w-[min(100%,440px)]" />
          <div className="intro mt-4 [--d:200ms]">
            <h2 className="text-[clamp(1.75rem,2.8vw,2.75rem)] leading-[1.25] font-bold tracking-[-0.035em]">
              당신의 시간이,
              <br />
              누군가의 가능성이 됩니다.
            </h2>
            <p className="mt-4 max-w-sm text-body-md text-white/75 lg:text-body-lg">한 시간을 나누면 한 시간을 배울 수 있어요. 돈이 아닌 시간으로 연결되는 재능 교환.</p>
          </div>
        </div>

        <p className="flex items-center gap-2 text-caption font-semibold text-white/60">
          <span className="h-px w-8 bg-white/40" aria-hidden />1 Hour = 1 Time Coin
        </p>
      </div>
    </aside>
  );
}
