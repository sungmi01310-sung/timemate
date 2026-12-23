"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 위·아래 막대 그래프 (SVG 직접 작성 — 차트 라이브러리 없음, CoinFlowChart 와 같은 규칙)
 *
 * - 축 하나: 0 기준선 위 = up 계열, 아래 = down 계열 (두 값의 단위가 같을 때만 쓴다)
 * - 색: dataviz 기본 검증 팔레트 slot1(파랑)·slot2(주황) — 색약 대비 검증된 쌍. 범례 + 표 보기로 색에만 의존하지 않는다
 * - 서버가 집계한 값만 그린다. 값을 만들어 넣지 않는다.
 */
export const UP_COLOR = "#3867ed";
export const DOWN_COLOR = "#f47230";
const H = 220;
const PAD = { top: 16, right: 8, bottom: 26, left: 48 };

export interface MirrorPoint {
  key: string;
  label: string;
  title: string;
  up: number;
  down: number;
}

export function MirrorBarChart({
  points,
  upLabel,
  downLabel,
  format,
  axisFormat = String,
  ariaLabel,
  emptyText,
}: {
  points: MirrorPoint[];
  upLabel: string;
  downLabel: string;
  format: (v: number) => string;
  /** 세로축 눈금 라벨 (짧게) */
  axisFormat?: (v: number) => string;
  ariaLabel: string;
  emptyText: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totalUp = points.reduce((s, p) => s + p.up, 0);
  const totalDown = points.reduce((s, p) => s + p.down, 0);
  const max = Math.max(1, ...points.map((p) => Math.max(p.up, p.down)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const mid = PAD.top + plotH / 2;
  const half = plotH / 2;
  const slot = plotW / Math.max(1, points.length);
  const barW = Math.max(1.5, Math.min(18, slot - 2));
  const y = (v: number) => (v / max) * half;
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotW / 56))));
  const hp = hover !== null ? points[hover] : null;
  const empty = totalUp === 0 && totalDown === 0;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: UP_COLOR }} aria-hidden />
          {upLabel} (위) {format(totalUp)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: DOWN_COLOR }} aria-hidden />
          {downLabel} (아래) {format(totalDown)}
        </span>
      </div>

      <div className="relative" ref={boxRef}>
        {empty ? (
          <div className="flex h-[140px] items-center justify-center rounded-md bg-gray-50 px-4 text-center text-body-sm text-fg-muted">{emptyText}</div>
        ) : (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full" role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
            {[max, 0, -max].map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={W - PAD.right} y1={mid - y(v)} y2={mid - y(v)} stroke="var(--color-divider)" strokeWidth={v === 0 ? 1.5 : 1} />
                <text x={PAD.left - 6} y={mid - y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-fg-muted)">
                  {axisFormat(Math.abs(v))}
                </text>
              </g>
            ))}
            {points.map((p, i) => {
              const cx = PAD.left + slot * i + slot / 2;
              const x = cx - barW / 2;
              const r = Math.min(4, barW / 2);
              return (
                <g key={p.key}>
                  {hover === i && <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH} fill="var(--color-gray-100)" />}
                  {p.up > 0 && <path d={barUp(x, mid - 1, barW, y(p.up), r)} fill={UP_COLOR} />}
                  {p.down > 0 && <path d={barDown(x, mid + 1, barW, y(p.down), r)} fill={DOWN_COLOR} />}
                  {i % labelEvery === 0 && (
                    <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--color-fg-muted)">
                      {p.label}
                    </text>
                  )}
                  <rect
                    x={PAD.left + slot * i}
                    y={PAD.top}
                    width={slot}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    tabIndex={p.up || p.down ? 0 : -1}
                    aria-label={`${p.title} ${upLabel} ${format(p.up)}, ${downLabel} ${format(p.down)}`}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {hp && hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 min-w-36 -translate-x-1/2 rounded-md border border-divider bg-surface px-3 py-2 text-caption shadow-md"
            style={{ left: `${Math.min(85, Math.max(15, ((PAD.left + slot * hover + slot / 2) / W) * 100))}%` }}
          >
            <p className="font-semibold">{hp.title}</p>
            <p className="mt-0.5 flex items-center gap-1.5">
              <span className="size-2 rounded-sm" style={{ background: UP_COLOR }} />
              {upLabel} <b className="ml-auto">{format(hp.up)}</b>
            </p>
            <p className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm" style={{ background: DOWN_COLOR }} />
              {downLabel} <b className="ml-auto">{format(hp.down)}</b>
            </p>
          </div>
        )}
      </div>

      {!empty && (
        <details className="mt-3 text-body-sm">
          <summary className="cursor-pointer font-semibold text-fg-secondary">표로 보기</summary>
          <div className="mt-2 max-h-60 overflow-auto rounded-md border border-divider">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-surface-muted text-caption text-fg-muted">
                <tr>
                  <th className="px-3 py-2 font-semibold">기간</th>
                  <th className="px-3 py-2 text-right font-semibold">{upLabel}</th>
                  <th className="px-3 py-2 text-right font-semibold">{downLabel}</th>
                </tr>
              </thead>
              <tbody>
                {points
                  .filter((p) => p.up || p.down)
                  .map((p) => (
                    <tr key={p.key} className="border-t border-divider">
                      <td className="px-3 py-1.5">{p.title}</td>
                      <td className="px-3 py-1.5 text-right">{format(p.up)}</td>
                      <td className="px-3 py-1.5 text-right">{format(p.down)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

function barUp(x: number, base: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${base} V${base - h + rr} Q${x},${base - h} ${x + rr},${base - h} H${x + w - rr} Q${x + w},${base - h} ${x + w},${base - h + rr} V${base} Z`;
}
function barDown(x: number, base: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${base} V${base + h - rr} Q${x},${base + h} ${x + rr},${base + h} H${x + w - rr} Q${x + w},${base + h} ${x + w},${base + h - rr} V${base} Z`;
}
