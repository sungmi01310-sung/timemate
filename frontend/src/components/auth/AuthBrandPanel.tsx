import { Logo } from "@/components/brand/Logo";

/**
 * 인증 화면 좌측 브랜드 영역 (PC·태블릿)
 * 그래픽: 두 개의 궤도가 서로 맞물려 도는 "시간 교환" 다이얼 + 가운데 Time Coin
 *         양옆의 작은 카드 = 내가 준 1시간(+1 TC) / 받은 1시간(-1 TC)
 */
export function AuthBrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-navy text-white md:flex md:flex-col" aria-label="TIMEMATE 소개">
      {/* 배경 광원 */}
      <div className="pointer-events-none absolute -top-40 -left-32 size-[520px] rounded-full bg-sub/20 blur-[120px]" aria-hidden />
      <div className="pointer-events-none absolute -right-40 -bottom-48 size-[560px] rounded-full bg-point/15 blur-[130px]" aria-hidden />

      <div className="relative z-10 flex flex-1 flex-col px-8 py-8 lg:px-14 lg:py-12">
        <Logo href="/" inverse size={32} />

        <div className="my-auto flex flex-col items-center gap-10 py-10 lg:items-start">
          <TimeExchangeGraphic />
          <div className="max-w-md text-center lg:text-left">
            <h2 className="text-[26px] leading-[1.35] font-bold tracking-[-0.02em] lg:text-[34px]">
              당신의 시간이
              <br />
              <span className="bg-gradient-to-r from-point to-sub bg-clip-text text-transparent">새로운 가능성</span>이 되는 곳.
            </h2>
            <p className="mt-4 text-body-md text-white/65 lg:text-body-lg">
              서로의 재능을 나누고 함께 성장하는 시간,
              <br className="hidden lg:block" /> TIMEMATE에서 시작하세요.
            </p>
          </div>
        </div>

        <p className="text-caption text-white/40">1시간 = 1 Time Coin · 돈이 아닌 시간으로 연결되는 재능 교환</p>
      </div>
    </aside>
  );
}

function TimeExchangeGraphic() {
  return (
    <div className="relative mx-auto aspect-square w-[min(100%,300px)] lg:mx-0 lg:w-[340px]" aria-hidden>
      <svg viewBox="0 0 340 340" className="size-full">
        <defs>
          <linearGradient id="tm-orbit-a" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#34F5C6" />
            <stop offset="1" stopColor="#1DCEF6" />
          </linearGradient>
          <linearGradient id="tm-orbit-b" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1DCEF6" />
            <stop offset="1" stopColor="#2F455B" />
          </linearGradient>
          <radialGradient id="tm-coin" cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor="#7DFADB" />
            <stop offset="0.55" stopColor="#34F5C6" />
            <stop offset="1" stopColor="#15CFA2" />
          </radialGradient>
        </defs>

        {/* 다이얼 눈금 (12개 = 시계) */}
        <g stroke="rgba(255,255,255,0.18)" strokeWidth="2" strokeLinecap="round">
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i * Math.PI) / 6;
            const r1 = 150;
            const r2 = i % 3 === 0 ? 136 : 142;
            return (
              <line
                key={i}
                x1={170 + r1 * Math.sin(a)}
                y1={170 - r1 * Math.cos(a)}
                x2={170 + r2 * Math.sin(a)}
                y2={170 - r2 * Math.cos(a)}
              />
            );
          })}
        </g>
        <circle cx="170" cy="170" r="120" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
        <circle cx="170" cy="170" r="96" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

        {/* 서로 반대로 도는 두 궤도 = 주고받는 시간 */}
        <g className="origin-center animate-[spin_18s_linear_infinite] motion-reduce:animate-none" style={{ transformOrigin: "170px 170px" }}>
          <path d="M170 50 A120 120 0 0 1 290 170" fill="none" stroke="url(#tm-orbit-a)" strokeWidth="10" strokeLinecap="round" />
          <circle cx="290" cy="170" r="9" fill="#34F5C6" />
        </g>
        <g className="animate-[spin_24s_linear_infinite_reverse] motion-reduce:animate-none" style={{ transformOrigin: "170px 170px" }}>
          <path d="M170 266 A96 96 0 0 1 74 170" fill="none" stroke="url(#tm-orbit-b)" strokeWidth="10" strokeLinecap="round" />
          <circle cx="74" cy="170" r="8" fill="#1DCEF6" />
        </g>

        {/* 가운데 Time Coin */}
        <circle cx="170" cy="170" r="56" fill="url(#tm-coin)" />
        <circle cx="170" cy="170" r="45" fill="none" stroke="rgba(29,33,41,0.25)" strokeWidth="2" strokeDasharray="3 5" />
        <text x="170" y="166" textAnchor="middle" fontSize="30" fontWeight="800" fill="#1D2129" letterSpacing="-1">
          1h
        </text>
        <text x="170" y="190" textAnchor="middle" fontSize="12" fontWeight="700" fill="#1D2129" opacity="0.75">
          = 1 TC
        </text>
      </svg>

      {/* 떠 있는 거래 카드 */}
      <div className="absolute top-[6%] -right-2 animate-float rounded-lg border border-white/10 bg-white/10 px-3.5 py-2.5 shadow-lg backdrop-blur-md motion-reduce:animate-none lg:-right-10">
        <p className="text-[11px] text-white/60">디자인 멘토링 1시간</p>
        <p className="text-body-sm font-bold text-point">+1 TC 적립</p>
      </div>
      <div className="absolute bottom-[8%] -left-2 animate-float-alt rounded-lg border border-white/10 bg-white/10 px-3.5 py-2.5 shadow-lg backdrop-blur-md motion-reduce:animate-none lg:-left-8">
        <p className="text-[11px] text-white/60">기타 레슨 1시간</p>
        <p className="text-body-sm font-bold text-sub">−1 TC 사용</p>
      </div>
    </div>
  );
}
