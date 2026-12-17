"use client";

import { useEffect, useRef, useState } from "react";
import type { WalletStatistics } from "@/lib/api/wallet";
import { formatDateKey } from "@/lib/booking/policy";

/**
 * 날짜별 적립·사용 막대 그래프 (SVG 직접 작성 — 차트 라이브러리 없음)
 *
 * - 하나의 축: 0 기준선 위쪽 = 적립, 아래쪽 = 사용 (두 값의 단위가 같은 TC 라서 한 축에 표시)
 * - 색: dataviz 기본 검증 팔레트 slot1(파랑)·slot2(주황) — 색약 대비 검증 통과. 범례 + 표 보기로 색에만 의존하지 않음
 * - 막대 위에 마우스를 올리거나 포커스하면 그 날짜의 값을 보여준다
 * - 서버(GET /wallet/me/statistics) 응답만 그린다. 값을 만들어 넣지 않는다.
 */
const EARN = "#257de0";
const SPEND = "#f47230";
const H = 220;
const PAD = { top: 16, right: 8, bottom: 26, left: 28 };

export function CoinFlowChart({ data }: { data: WalletStatistics }) {
  const [hover, setHover] = useState<number | null>(null);
  // 실제 너비로 그려 글자 크기(11px)가 화면 크기에 따라 커지거나 작아지지 않게 한다
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pts = data.points;
  const max = Math.max(1, ...pts.map((p) => Math.max(p.earned, p.spent)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const mid = PAD.top + plotH / 2;
  const half = plotH / 2;
  const slot = plotW / pts.length;
  const barW = Math.max(1.5, Math.min(14, slot - 2)); // 막대 사이 2px 간격
  const y = (v: number) => (v / max) * half;
  const labelEvery = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(plotW / 56)))); // 라벨 간격 최소 56px
  const hp = hover !== null ? pts[hover] : null;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-secondary" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: EARN }} />
          적립 (위) {data.totalEarned} TC
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: SPEND }} />
          사용 (아래) {data.totalSpent} TC
        </span>
      </div>

      <div className="relative" ref={boxRef}>
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block max-w-full"
          role="img"
          aria-label={`${formatDateKey(data.from)}부터 ${formatDateKey(data.to)}까지 적립 ${data.totalEarned} TC, 사용 ${data.totalSpent} TC`}
          onMouseLeave={() => setHover(null)}
        >
          {/* 눈금: 최대값·0·-최대값 */}
          {[max, 0, -max].map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={W - PAD.right} y1={mid - y(v)} y2={mid - y(v)} stroke="var(--color-divider)" strokeWidth={v === 0 ? 1.5 : 1} />
              <text x={PAD.left - 6} y={mid - y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-fg-muted)">
                {Math.abs(v)}
              </text>
            </g>
          ))}

          {pts.map((p, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            const x = cx - barW / 2;
            const r = Math.min(4, barW / 2);
            return (
              <g key={p.date}>
                {hover === i && <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH} fill="var(--color-gray-100)" />}
                {p.earned > 0 && <path d={barUp(x, mid - 1, barW, y(p.earned), r)} fill={EARN} />}
                {p.spent > 0 && <path d={barDown(x, mid + 1, barW, y(p.spent), r)} fill={SPEND} />}
                {i % labelEvery === 0 && (
                  <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--color-fg-muted)">
                    {Number(p.date.slice(5, 7))}/{Number(p.date.slice(8, 10))}
                  </text>
                )}
                {/* 막대보다 넓은 마우스 영역 */}
                <rect
                  x={PAD.left + slot * i}
                  y={PAD.top}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  tabIndex={p.earned || p.spent ? 0 : -1}
                  aria-label={`${formatDateKey(p.date)} 적립 ${p.earned} TC, 사용 ${p.spent} TC`}
                />
              </g>
            );
          })}
        </svg>

        {hp && hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 min-w-32 -translate-x-1/2 rounded-md border border-divider bg-surface px-3 py-2 text-caption shadow-md"
            style={{ left: `${((PAD.left + slot * hover + slot / 2) / W) * 100}%` }}
          >
            <p className="font-semibold">{formatDateKey(hp.date)}</p>
            <p className="mt-0.5 flex items-center gap-1.5">
              <span className="size-2 rounded-sm" style={{ background: EARN }} />
              적립 <b className="ml-auto">{hp.earned} TC</b>
            </p>
            <p className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm" style={{ background: SPEND }} />
              사용 <b className="ml-auto">{hp.spent} TC</b>
            </p>
          </div>
        )}
      </div>

      <details className="mt-3 text-body-sm">
        <summary className="cursor-pointer font-semibold text-fg-secondary">표로 보기</summary>
        <div className="mt-2 max-h-60 overflow-auto rounded-md border border-divider">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-surface-muted text-caption text-fg-muted">
              <tr>
                <th className="px-3 py-2 font-semibold">날짜</th>
                <th className="px-3 py-2 text-right font-semibold">적립</th>
                <th className="px-3 py-2 text-right font-semibold">사용</th>
              </tr>
            </thead>
            <tbody>
              {pts
                .filter((p) => p.earned || p.spent)
                .map((p) => (
                  <tr key={p.date} className="border-t border-divider">
                    <td className="px-3 py-1.5">{formatDateKey(p.date)}</td>
                    <td className="px-3 py-1.5 text-right">{p.earned} TC</td>
                    <td className="px-3 py-1.5 text-right">{p.spent} TC</td>
                  </tr>
                ))}
              {!pts.some((p) => p.earned || p.spent) && (
                <tr>
                  <td colSpan={3} className="px-3 py-3 text-center text-fg-muted">
                    이 기간에는 적립·사용 내역이 없어요.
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

/** 기준선에서 위로 자라는 막대 (끝만 둥글게) */
function barUp(x: number, base: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${base} V${base - h + rr} Q${x},${base - h} ${x + rr},${base - h} H${x + w - rr} Q${x + w},${base - h} ${x + w},${base - h + rr} V${base} Z`;
}

/** 기준선에서 아래로 자라는 막대 */
function barDown(x: number, base: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${base} V${base + h - rr} Q${x},${base + h} ${x + rr},${base + h} H${x + w - rr} Q${x + w},${base + h} ${x + w},${base + h - rr} V${base} Z`;
}
