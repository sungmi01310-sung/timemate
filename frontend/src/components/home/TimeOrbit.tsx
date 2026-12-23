import { useId } from "react";
import { cx } from "@/lib/format";

/**
 * 메인 비주얼 3D 오브젝트 — "서로를 도는 시간"
 * 비스듬히 기운 두 개의 고리가 가운데 구(나의 시간)를 서로 반대 방향으로 돈다
 * = 시간을 주고받으며 연결되는 TIMEMATE 의 교환 구조. (로고의 두 화살표 고리를 입체로 재해석)
 *
 * 이미지 파일 없이 CSS 3D(preserve-3d) + SVG 그라데이션으로만 그린다.
 * 위치(absolute 등)는 부모가 className 으로 정한다. 없으면 relative.
 * 부모가 --sy(스크롤) · --mx/--my(포인터) 변수를 주면 살짝 움직인다. 장식이므로 aria-hidden.
 */
export function TimeOrbit({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cx("pointer-events-none aspect-square select-none [perspective:1800px]", className ?? "relative")}>
      {/* 바닥 빛 번짐 */}
      <div className="absolute inset-[18%] rounded-full bg-[radial-gradient(circle,rgb(96_184_242/0.45),transparent_68%)] blur-2xl" />

      <div
        className="absolute inset-0 [transform-style:preserve-3d]"
        style={{
          transform:
            "translateY(calc(var(--sy, 0) * -48px)) rotateY(calc(var(--mx, 0) * 9deg)) rotateX(calc(var(--my, 0) * -7deg))",
          transition: "transform 600ms cubic-bezier(0.2, 0.7, 0.1, 1)",
        }}
      >
        {/* 고리 1: 크게, 앞으로 기울어짐 */}
        <div className="absolute inset-[2%] [transform-style:preserve-3d]" style={{ transform: "rotateX(70deg) rotateY(-16deg)" }}>
          <div className="size-full animate-orbit">
            <Ring arc={300} width={46} from="#3867ED" via="#60B8F2" to="#D6EEFD" dot="#3867ED" />
          </div>
        </div>
        {/* 고리 2: 작게, 반대로 기울어 반대 방향으로 */}
        <div className="absolute inset-[17%] [transform-style:preserve-3d]" style={{ transform: "rotateX(64deg) rotateY(34deg)" }}>
          <div className="size-full animate-orbit-reverse">
            <Ring arc={250} width={40} from="#60B8F2" via="#8FD3F8" to="#EAF6FE" dot="#60B8F2" />
          </div>
        </div>

        {/* 가운데 구 = 나의 시간 */}
        <div className="absolute inset-[31%] animate-float rounded-full bg-[radial-gradient(circle_at_32%_26%,#ffffff_0%,#d7ecfd_16%,#7cc4f5_42%,#3f72ee_74%,#2b4fc6_100%)] shadow-[inset_-22px_-34px_70px_rgb(20_40_140/0.38),inset_20px_22px_44px_rgb(255_255_255/0.55),0_50px_90px_-30px_rgb(56_103_237/0.6)]">
          {/* 시계 눈금 */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 size-full opacity-60">
            {Array.from({ length: 12 }, (_, i) => {
              const a = (i * Math.PI) / 6;
              const r1 = 44;
              const r2 = i % 3 === 0 ? 38 : 41;
              return (
                <line
                  key={i}
                  x1={50 + r1 * Math.sin(a)}
                  y1={50 - r1 * Math.cos(a)}
                  x2={50 + r2 * Math.sin(a)}
                  y2={50 - r2 * Math.cos(a)}
                  stroke="white"
                  strokeWidth={i % 3 === 0 ? 1.6 : 0.9}
                  strokeLinecap="round"
                />
              );
            })}
          </svg>
          {/* 반사광 */}
          <div className="absolute top-[12%] left-[20%] h-[22%] w-[34%] -rotate-[24deg] rounded-full bg-white/55 blur-md" />
        </div>
      </div>
    </div>
  );
}

/** 끝이 둥근 두꺼운 원호 + 안쪽 하이라이트 + 끝에 작은 구슬(오가는 시간) */
function Ring({ arc, width, from, via, to, dot }: { arc: number; width: number; from: string; via: string; to: string; dot: string }) {
  const uid = useId().replace(/:/g, "");
  const r = 400 - width;
  const c = 2 * Math.PI * r;
  const len = (c * arc) / 360;
  return (
    <svg viewBox="0 0 800 800" className="size-full overflow-visible">
      <defs>
        <linearGradient id={`g-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={from} />
          <stop offset="0.55" stopColor={via} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
      </defs>
      <circle cx="400" cy="400" r={r} fill="none" stroke={`url(#g-${uid})`} strokeWidth={width} strokeLinecap="round" strokeDasharray={`${len} ${c}`} />
      <circle
        cx="400"
        cy="400"
        r={r - width * 0.18}
        fill="none"
        stroke="white"
        strokeOpacity="0.55"
        strokeWidth={width * 0.14}
        strokeLinecap="round"
        strokeDasharray={`${len * 0.72} ${c}`}
        strokeDashoffset={-len * 0.08}
      />
      {/* 원호가 끝나는 지점의 구슬 */}
      <circle
        cx={400 + r * Math.cos((arc * Math.PI) / 180 + 0.18)}
        cy={400 + r * Math.sin((arc * Math.PI) / 180 + 0.18)}
        r={width * 0.42}
        fill={dot}
      />
    </svg>
  );
}
