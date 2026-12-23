"use client";

import type { ReactNode } from "react";
import { Check, RotateCcw } from "lucide-react";
import { Select } from "@/components/common";
import { cx } from "@/lib/format";
import { HOUR_OPTIONS, countActiveFilters, hourLabel, resetFilters, type HourOption, type TalentQuery } from "@/lib/talentQuery";

export interface FilterPanelProps {
  query: TalentQuery;
  onChange: (patch: Partial<TalentQuery>) => void;
  regions: string[];
  /** 로그인 사용자의 사용 가능 코인 (비회원이면 undefined) */
  availableCoin?: number;
  className?: string;
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3 border-t border-divider pt-5">
      <legend className="float-left mb-3 w-full text-body-md font-bold text-fg">{title}</legend>
      {children}
      {hint && <p className="text-caption font-normal text-fg-muted">{hint}</p>}
    </fieldset>
  );
}

/** 필터 선택지 — 테두리 상자 대신 옅은 배경 알약, 선택되면 진한 글자 + 체크 */
function Option({ selected, onClick, disabled, children }: { selected: boolean; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-[14px] whitespace-nowrap transition-colors",
        selected ? "bg-fg font-semibold text-white" : "bg-gray-100 font-medium text-fg-secondary enabled:hover:bg-gray-200 enabled:hover:text-fg",
        "disabled:cursor-not-allowed disabled:text-fg-disabled",
      )}
    >
      {selected && <Check size={14} aria-hidden />}
      {children}
    </button>
  );
}

/**
 * 재능 필터 (여러 조건 동시 적용).
 * PC: 왼쪽 사이드바 / 태블릿·모바일: 필터 바텀시트 안에 같은 컴포넌트를 재사용
 */
export function FilterPanel({ query, onChange, regions, availableCoin, className }: FilterPanelProps) {
  const toggleHour = (h: HourOption) =>
    onChange({ hours: query.hours.includes(h) ? query.hours.filter((x) => x !== h) : [...query.hours, h] });
  const active = countActiveFilters(query);
  const canAfford = availableCoin !== undefined;

  return (
    <div className={cx("flex flex-col gap-5", className)}>
      <div className="flex items-center justify-between">
        <h2 className="text-[18px] font-bold tracking-[-0.02em]">
          필터{active > 0 && <span className="ml-1.5 text-point">{active}</span>}
        </h2>
        <button
          type="button"
          onClick={() => onChange(resetFilters(query))}
          disabled={active === 0}
          className="inline-flex items-center gap-1 rounded-sm text-body-sm font-semibold text-fg-muted enabled:hover:text-fg disabled:opacity-40"
        >
          <RotateCcw size={14} />
          초기화
        </button>
      </div>

      <Group title="진행 방식" hint="'온·오프라인' 재능은 두 조건 모두에 포함돼요.">
        <div className="flex flex-wrap gap-1.5">
          {([null, "online", "offline"] as const).map((m) => (
            <Option key={m ?? "all"} selected={query.mode === m} onClick={() => onChange({ mode: m, region: m === "online" ? null : query.region })}>
              {m === null ? "전체" : m === "online" ? "온라인" : "오프라인"}
            </Option>
          ))}
        </div>
      </Group>

      <Group title="지역" hint={query.mode === "online" ? "온라인만 볼 때는 지역을 선택할 수 없어요." : "오프라인 진행이 가능한 재능에 적용돼요."}>
        <Select
          aria-label="지역"
          size="sm"
          value={query.region ?? ""}
          disabled={query.mode === "online"}
          onChange={(e) => onChange({ region: e.target.value || null })}
          options={[{ value: "", label: "전체 지역" }, ...regions.map((r) => ({ value: r, label: r }))]}
        />
      </Group>

      <Group title="소요 시간 · 필요 Time Coin" hint="1시간 = 1 Time Coin 이라 소요 시간과 필요 코인은 같아요.">
        <div className="flex flex-wrap gap-1.5">
          {HOUR_OPTIONS.map((h) => (
            <Option key={h} selected={query.hours.includes(h)} onClick={() => toggleHour(h)}>
              {hourLabel(h)} · {h}
              {h === 3 ? "+" : ""} TC
            </Option>
          ))}
        </div>
        <label
          className={cx(
            "flex items-start gap-2.5 rounded-sm px-3 py-3 text-body-sm transition-colors",
            !canAfford ? "cursor-not-allowed bg-gray-100 text-fg-disabled" : "cursor-pointer bg-sky-tint hover:bg-[#e6f1fb]",
          )}
        >
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-point"
            checked={query.affordable && canAfford}
            disabled={!canAfford}
            onChange={(e) => onChange({ affordable: e.target.checked })}
          />
          <span className={cx("font-semibold", canAfford && "text-fg")}>
            내 코인으로 이용 가능한 재능만
            <span className="block text-caption font-normal text-fg-muted">
              {!canAfford ? "로그인하면 사용할 수 있어요" : `사용 가능 ${availableCoin} TC 이내`}
            </span>
          </span>
        </label>
      </Group>

      {/* 평점 필터는 서버가 아직 지원하지 않으므로 선택지를 기능처럼 보여 주지 않는다 */}
      <Group title="최소 평점">
        <p className="text-body-sm text-fg-muted">후기·평점 집계가 열리면 평점으로 고를 수 있어요.</p>
      </Group>
    </div>
  );
}
