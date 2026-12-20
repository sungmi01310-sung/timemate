"use client";

import { useEffect, useRef } from "react";
import type { StatActivity } from "@/lib/api/statistics";

/**
 * 활동 히트맵 (최근 53주, 일요일 시작) — SVG 없이 CSS 격자
 * 순차 색: 파랑 한 색상의 밝기 단계(0~4). 0 은 회색. 서버가 정한 단계(level)를 그대로 칠한다.
 * 칸마다 title 로 날짜·횟수를 보여 주고, 표 보기에서 활동한 날을 글로 확인할 수 있다.
 */
const LEVEL_BG = ["var(--color-gray-100)", "#cfe2f8", "#8dbbee", "#4f93e3", "#1f5fae"];
const DOW = ["일", "", "화", "", "목", "", "토"];
const CELL = 12;
const GAP = 3;

export function ActivityHeatmap({ data }: { data: StatActivity }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth; // 최근 주가 보이도록
  }, [data]);

  const weeks: StatActivity["days"][] = [];
  data.days.forEach((d, i) => {
    if (i % 7 === 0) weeks.push([]);
    weeks.at(-1)!.push(d);
  });
  // 달이 바뀌는 주에 월 라벨
  const monthLabel = weeks.map((w, i) => {
    const first = w[0].date;
    const prev = i > 0 ? weeks[i - 1][0].date : null;
    return !prev || prev.slice(5, 7) !== first.slice(5, 7) ? `${Number(first.slice(5, 7))}월` : "";
  });
  const t = data.thresholds;
  const active = data.days.filter((d) => d.count > 0);

  return (
    <div>
      <div ref={scrollRef} className="overflow-x-auto pb-2">
        <div className="inline-flex gap-1.5" role="img" aria-label={`최근 ${weeks.length}주 동안 ${data.activeDays}일 활동, 총 ${data.totalActivities}회`}>
          <div className="flex flex-col pt-[18px]" style={{ gap: GAP }} aria-hidden>
            {DOW.map((d, i) => (
              <span key={i} className="text-[10px] leading-none text-fg-muted" style={{ height: CELL, lineHeight: `${CELL}px` }}>
                {d}
              </span>
            ))}
          </div>
          <div>
            <div className="flex h-[18px]" style={{ gap: GAP }} aria-hidden>
              {weeks.map((_, i) => (
                <span key={i} className="text-[10px] whitespace-nowrap text-fg-muted" style={{ width: CELL }}>
                  {monthLabel[i]}
                </span>
              ))}
            </div>
            <div className="flex" style={{ gap: GAP }}>
              {weeks.map((w, i) => (
                <div key={i} className="flex flex-col" style={{ gap: GAP }}>
                  {w.map((d) => (
                    <span
                      key={d.date}
                      title={`${d.date} · 활동 ${d.count}회`}
                      className="block rounded-[3px]"
                      style={{ width: CELL, height: CELL, background: LEVEL_BG[d.level] }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-caption text-fg-muted">
        <span>거래 완료 · 챌린지 인증 · 글 · 댓글을 하루 단위로 셌어요. (로그인은 세지 않아요)</span>
        <span className="inline-flex items-center gap-1" aria-label={`적음 0회부터 많음 ${t[3]}회 이상까지`}>
          적음
          {LEVEL_BG.map((bg, i) => (
            <span key={i} className="inline-block size-3 rounded-[3px]" style={{ background: bg }} aria-hidden />
          ))}
          많음
        </span>
      </div>
      <details className="mt-3 text-body-sm">
        <summary className="cursor-pointer font-semibold text-fg-secondary">활동한 날 표로 보기</summary>
        <div className="mt-2 max-h-60 overflow-auto rounded-md border border-divider">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-surface-muted text-caption text-fg-muted">
              <tr>
                <th className="px-3 py-2 font-semibold">날짜</th>
                <th className="px-3 py-2 text-right font-semibold">활동 수</th>
              </tr>
            </thead>
            <tbody>
              {active
                .slice()
                .reverse()
                .map((d) => (
                  <tr key={d.date} className="border-t border-divider">
                    <td className="px-3 py-1.5">{d.date}</td>
                    <td className="px-3 py-1.5 text-right">{d.count}회</td>
                  </tr>
                ))}
              {active.length === 0 && (
                <tr>
                  <td colSpan={2} className="px-3 py-3 text-center text-fg-muted">
                    아직 활동한 날이 없어요.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
