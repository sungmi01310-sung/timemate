"use client";

import { Users } from "lucide-react";
import { Reveal } from "@/components/common";
import { LineReveal } from "@/components/home/motion";
import { Photo } from "./Photo";
import { ScrollFillText } from "./scroll";
import type { AboutPhotoSrc } from "./photos";

const PRINCIPLES = [
  { no: "01", title: "모든 한 시간은 같은 가치", desc: "어떤 재능이든 나눈 시간을 기준으로 계산합니다. 누구의 한 시간이든 1 Time Coin이에요." },
  { no: "02", title: "가르치며 함께 성장", desc: "가르치는 사람도 배우는 사람도 경험을 나누며 새로운 가능성을 발견합니다." },
  { no: "03", title: "약속을 지키는 교환", desc: "거래 상태와 양쪽의 완료 확인을 바탕으로 Time Coin을 안전하게 정산합니다." },
];

/**
 * SECTION 02. Brand Philosophy — "시간의 가치를 다시 정의합니다."
 * 왼쪽 큰 문장 + 사진(마스크 등장), 오른쪽 스크롤할수록 차오르는 문단, 아래 세 가지 원칙(세로 구분선, 카드 없음).
 */
export function Philosophy({ photos }: { photos: AboutPhotoSrc }) {
  return (
    <section aria-labelledby="philosophy-title" className="bg-surface py-24 md:py-40">
      <div className="page-container">
        <p className="mb-8 flex items-center gap-3 text-body-sm font-semibold text-fg-secondary">
          <span className="h-px w-8 bg-fg" aria-hidden />
          TIMEMATE의 생각
        </p>
        <LineReveal id="philosophy-title" as="h2" className="text-statement" lines={["시간의 가치를", <>다시 <span className="text-point">정의</span>합니다.</>]} />

        <div className="mt-16 grid grid-cols-1 gap-12 md:mt-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
          <div className="group/photo lg:pt-24">
            <Photo name="philosophy" src={photos.philosophy} icon={Users} tone="sky" className="aspect-[4/5] w-full md:w-[70%] lg:w-full" />
          </div>
          <div className="flex flex-col justify-between gap-16">
            <ScrollFillText
              className="text-[clamp(1.5rem,2.6vw,2.375rem)] leading-[1.5] font-bold tracking-[-0.03em] text-fg"
              text="돈으로 사고파는 배움 대신, 서로의 시간을 나누는 배움. 누구의 한 시간이든 똑같이 1 Time Coin으로 계산합니다. 가르치는 사람과 배우는 사람이 같은 가치로 만나, 서로의 가능성을 넓혀 갑니다."
            />
            <ul className="grid grid-cols-1 border-t border-fg sm:grid-cols-3">
              {PRINCIPLES.map((p, i) => (
                <Reveal
                  as="li"
                  key={p.no}
                  delay={i * 100}
                  className="border-b border-border py-6 sm:border-b-0 sm:border-l sm:py-0 sm:pt-6 sm:pl-6 sm:first:border-l-0 sm:first:pl-0"
                >
                  <span className="text-body-sm font-bold text-point tabular-nums">{p.no}</span>
                  <p className="mt-3 text-[19px] font-bold tracking-[-0.02em]">{p.title}</p>
                  <p className="mt-2 text-body-md text-fg-secondary">{p.desc}</p>
                </Reveal>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
