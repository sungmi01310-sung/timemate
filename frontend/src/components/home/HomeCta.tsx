import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Reveal } from "@/components/common";
import { LineReveal } from "./motion";

const TILES = [
  { href: "/talents/new", eyebrow: "가르칠 수 있는 게 있다면", title: "내 재능 등록하기", desc: "가능한 시간과 방식만 정하면 바로 시작할 수 있어요." },
  { href: "/talents", eyebrow: "배우고 싶은 게 있다면", title: "재능 찾아보기", desc: "분야와 지역, 시간대로 나에게 맞는 메이트를 찾아요." },
];

/**
 * SECTION 07. CTA — 두 갈래의 시작 (나누기 / 배우기)
 * 마우스를 올리면 타일이 브랜드 그라데이션으로 차오른다. 터치 기기에서는 누르는 순간 같은 효과.
 */
export function HomeCta() {
  return (
    <section aria-labelledby="cta-title" className="bg-surface py-24 md:py-36">
      <div className="page-container">
        <LineReveal id="cta-title" className="text-statement" lines={["지금, 당신의", "한 시간을 시작하세요."]} />

        <div className="mt-12 grid grid-cols-1 gap-3 md:mt-16 md:grid-cols-2 md:gap-4">
          {TILES.map((t, i) => (
            <Reveal key={t.href} delay={i * 100}>
              <Link
                href={t.href}
                className="group relative isolate flex min-h-[260px] flex-col justify-between overflow-hidden rounded-3xl bg-gray-100 p-7 transition-colors duration-500 md:min-h-[320px] md:p-10"
              >
                {/* 차오르는 그라데이션 */}
                <span
                  aria-hidden
                  className="absolute inset-0 -z-10 origin-bottom scale-y-0 bg-brand-gradient transition-transform duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:scale-y-100 group-active:scale-y-100 motion-reduce:transition-none"
                />
                <span>
                  <span className="text-body-sm font-semibold text-fg-muted transition-colors duration-500 group-hover:text-white/80">{t.eyebrow}</span>
                  <span className="mt-3 block text-[30px] leading-tight font-extrabold tracking-[-0.04em] transition-colors duration-500 group-hover:text-white md:text-[44px]">{t.title}</span>
                </span>
                <span className="flex items-end justify-between gap-6">
                  <span className="max-w-xs text-body-md text-fg-secondary transition-colors duration-500 group-hover:text-white/85">{t.desc}</span>
                  <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-point text-white transition-[background-color,color,transform] duration-500 group-hover:translate-x-1 group-hover:bg-white group-hover:text-point">
                    <ArrowRight size={22} aria-hidden />
                  </span>
                </span>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
