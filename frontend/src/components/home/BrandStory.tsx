"use client";

import { Skeleton } from "@/components/common";
import { statisticsApi } from "@/lib/api/statistics";
import { useAsync } from "@/lib/useAsync";
import { cx } from "@/lib/format";
import { Reveal } from "@/components/common";
import { CountUp, LineReveal } from "./motion";

/**
 * SECTION 02. Brand Story — "시간을 나누고, 가능성을 넓히다."
 * 오른쪽 정렬 대형 타이포 + 왼쪽 설명 + 서비스 전체 공개 통계 4개.
 * 통계는 GET /statistics/public/summary 의 실제 값만 쓴다. 불러오지 못하면 숫자 줄을 숨기고 지어내지 않는다.
 */
export function BrandStory() {
  return (
    <section aria-labelledby="story-title" className="relative isolate overflow-hidden bg-surface py-24 md:py-36">
      <div aria-hidden className="absolute top-10 left-[8%] -z-10 size-[42vw] max-w-[560px] rounded-full bg-[radial-gradient(circle,rgb(96_184_242/0.28),transparent_66%)] blur-2xl" />

      <div className="page-container">
        <LineReveal
          id="story-title"
          className="text-statement md:text-right"
          lines={[
            "시간을 나누고,",
            <>
              가능성을 <span className="text-point">넓히다.</span>
            </>,
          ]}
        />

        <div className="mt-16 grid grid-cols-1 gap-12 md:mt-24 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:items-end lg:gap-16">
          <Reveal>
            <p className="text-[22px] leading-[1.6] font-semibold tracking-[-0.02em] text-fg md:text-[26px]">
              TIMEMATE에서는
              <br />
              <span className="text-point-strong">돈이 아닌 시간</span>으로
              <br />
              서로의 재능을 나눠요.
            </p>
            <p className="mt-5 max-w-sm text-body-lg text-fg-secondary">
              누구의 한 시간이든 똑같이 1 Time Coin. 가르치는 사람과 배우는 사람이 같은 가치로 만나 서로의 성장을 돕습니다.
            </p>
          </Reveal>
          <PublicStatsRow />
        </div>
      </div>
    </section>
  );
}

const hoursOf = (minutes: number) => Math.floor(minutes / 60);

function PublicStatsRow() {
  const res = useAsync(() => statisticsApi.publicSummary(), []);
  if (res.error) return null;
  const d = res.data;

  if (res.loading || !d) {
    return (
      <ul aria-label="TIMEMATE 공개 통계" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="flex h-44 flex-col justify-between rounded-2xl bg-gray-100 p-5">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-10 w-16 self-end" />
          </li>
        ))}
      </ul>
    );
  }

  const shareInMinutes = d.exchangedMinutes < 60;
  const items = [
    { label: "함께하는 회원", value: d.members, unit: "명" },
    {
      label: "지금까지 나눈 시간",
      value: shareInMinutes ? d.exchangedMinutes : hoursOf(d.exchangedMinutes),
      unit: shareInMinutes ? "분" : "시간",
      highlight: true,
    },
    { label: "완료된 재능 교환", value: d.completedTrades, unit: "건" },
    { label: "지금 만날 수 있는 재능", value: d.activeTalents, unit: "개" },
  ];

  return (
    <ul aria-label="TIMEMATE 공개 통계" className="grid grid-cols-2 gap-3 md:grid-cols-4 md:items-end">
      {items.map((x, i) => (
        <Reveal as="li" key={x.label} delay={i * 90}>
          <div
            className={cx(
              "flex flex-col justify-between rounded-2xl p-5 transition-transform duration-500 hover:-translate-y-1 md:p-6",
              x.highlight ? "h-48 bg-brand-soft text-white shadow-glow md:h-60" : "h-44 bg-gray-100 text-fg md:h-52",
            )}
          >
            <p className={cx("text-body-sm font-semibold md:text-body-md", x.highlight ? "text-white" : "text-fg-secondary")}>{x.label}</p>
            <p className="flex items-end justify-end gap-1 leading-none">
              <CountUp value={x.value} className="text-[44px] font-extrabold tracking-[-0.05em] md:text-[56px]" />
              <span className={cx("mb-1.5 text-body-md font-bold", x.highlight ? "text-white" : "text-fg-secondary")}>{x.unit}</span>
            </p>
          </div>
        </Reveal>
      ))}
    </ul>
  );
}
