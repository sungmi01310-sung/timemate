"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, CalendarPlus, Clock3, Check, ChevronLeft, ChevronRight, Pencil, Trash2, X } from "lucide-react";
import { Button, Card, ConfirmModal, EmptyState, ErrorState, LoadingRegion, Skeleton, Tabs } from "@/components/common";
import { calendarApi, type CalendarColorType, type CalendarEvent, type PersonalEventSaved } from "@/lib/api/my";
import { ApiError } from "@/lib/api/client";
import { formatDateKey } from "@/lib/booking/policy";
import { addDaysKey, addMonths, groupByDay, monthGrid, monthOf, todayKstKey, weekDays, formatMonthTitle } from "@/lib/my/calendarDate";
import { CALENDAR_TYPE_META, eventStatusLabel, kstTime, lastDayOf } from "@/lib/my/calendarMeta";
import { useMyRealtime } from "@/lib/my/realtime";
import { useRefreshable } from "@/lib/useRefreshable";
import { useNow } from "@/lib/useNow";
import { cx } from "@/lib/format";
import { toast } from "@/store/toastStore";
import { PersonalEventModal } from "./PersonalEventModal";

type View = "month" | "week";
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const TYPES: CalendarColorType[] = ["TALENT", "STUDY", "CHALLENGE", "PERSONAL"];

/**
 * /my/calendar — 통합 캘린더 (STEP 10)
 * - 재능 교환 예약·참여 모임·참여 챌린지·개인 일정을 한 화면에 (GET /calendar/me, CSS Grid — 캘린더 라이브러리 없음)
 * - 색 + 아이콘 + 이름을 함께 써서 색만으로 구분하지 않는다
 * - 개인 일정만 추가·수정·삭제할 수 있다. 예약은 캘린더에서 지워지지 않으며, 거래 취소는 거래 상세의 기존 기능으로만 한다
 * - 날짜는 모두 KST 문자열 기준 (브라우저 시간대와 무관)
 */
export function CalendarPage() {
  const now = useNow();
  if (now === null) {
    return (
      <LoadingRegion label="캘린더를 준비하는 중">
        <Skeleton className="h-[560px] w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  return <CalendarInner today={todayKstKey(now)} />;
}

function CalendarInner({ today }: { today: string }) {
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [hidden, setHidden] = useState<CalendarColorType[]>([]);
  const [modal, setModal] = useState<{ editing: CalendarEvent | null } | null>(null);
  const [deleting, setDeleting] = useState<CalendarEvent | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [overlaps, setOverlaps] = useState<{ title: string; items: CalendarEvent[] } | null>(null);

  const days = view === "month" ? monthGrid(anchor) : weekDays(anchor);
  const start = days[0];
  const end = days[days.length - 1];
  const data = useRefreshable(() => calendarApi.range(start, end), [start, end]);
  useMyRealtime(data.refresh);

  const visible = useMemo(() => (data.data?.events ?? []).filter((e) => !hidden.includes(e.colorType)), [data.data, hidden]);
  const byDay = useMemo(() => groupByDay(visible), [visible]);
  const selectedEvents = byDay.get(selected) ?? [];

  const move = (dir: -1 | 1) => {
    const next = view === "month" ? addMonths(anchor, dir) : addDaysKey(anchor, dir * 7);
    setAnchor(next);
    setSelected(view === "month" ? (monthOf(next) === monthOf(today) ? today : `${monthOf(next)}-01`) : next);
  };
  const goToday = () => {
    setAnchor(today);
    setSelected(today);
  };

  const onSaved = (r: PersonalEventSaved, mode: "create" | "update") => {
    setModal(null);
    toast.success(mode === "create" ? "일정을 추가했어요." : "일정을 수정했어요.");
    setOverlaps(r.overlaps.length ? { title: r.event.title, items: r.overlaps } : null);
    setSelected(r.event.startAt.slice(0, 10));
    data.refresh();
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await calendarApi.remove(deleting.sourceId);
      toast.success("개인 일정을 삭제했어요.");
      setDeleting(null);
      setOverlaps(null); // 지운 일정에 대한 겹침 안내는 더 이상 의미가 없다
      data.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "일정을 삭제하지 못했어요.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const title = view === "month" ? formatMonthTitle(anchor) : `${formatDateKey(days[0])} ~ ${formatDateKey(days[6])}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">나의 시간, 나의 성장.</h1>
          <p className="mt-1 text-body-sm text-fg-muted">재능 교환과 성장 일정을 한눈에 관리해 보세요.</p>
        </div>
        <Button variant="outline" href="/my/talents" leftIcon={<Clock3 size={16} />} title="재능마다 제공 가능한 요일·시간을 설정해요">
          제공 가능 시간 설정
        </Button>
        <Button leftIcon={<CalendarPlus size={16} />} onClick={() => setModal({ editing: null })}>
          일정 추가
        </Button>
      </div>

      {overlaps && (
        <div role="status" className="flex items-start gap-3 rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-body-sm text-warning">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">&lsquo;{overlaps.title}&rsquo;과 시간이 겹치는 일정이 있어요. 저장은 되었으니 필요하면 시간을 조정해 주세요.</p>
            <ul className="mt-1 list-disc pl-5">
              {overlaps.items.map((e) => (
                <li key={e.id}>
                  {CALENDAR_TYPE_META[e.colorType].label} · {e.title} ({formatDateKey(e.startAt.slice(0, 10))} {kstTime(e.startAt)}~{kstTime(e.endAt)})
                </li>
              ))}
            </ul>
          </div>
          <button type="button" aria-label="안내 닫기" className="rounded p-1 hover:bg-warning/10" onClick={() => setOverlaps(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-divider px-4 py-3 md:px-5">
          <div className="flex items-center gap-1">
            <button type="button" aria-label={view === "month" ? "이전 달" : "이전 주"} className="grid size-9 place-items-center rounded-md hover:bg-gray-100" onClick={() => move(-1)}>
              <ChevronLeft size={18} />
            </button>
            <h2 className="min-w-[8.5rem] text-center text-h3" aria-live="polite">
              {title}
            </h2>
            <button type="button" aria-label={view === "month" ? "다음 달" : "다음 주"} className="grid size-9 place-items-center rounded-md hover:bg-gray-100" onClick={() => move(1)}>
              <ChevronRight size={18} />
            </button>
          </div>
          <Button size="sm" variant="outline" onClick={goToday}>
            오늘
          </Button>
          <Tabs<View>
            className="ml-auto"
            variant="pill"
            ariaLabel="보기 방식"
            value={view}
            onChange={(v) => {
              setView(v);
              setAnchor(selected);
            }}
            items={[
              { value: "month", label: "월간" },
              { value: "week", label: "주간" },
            ]}
          />
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-divider px-4 py-2.5 md:px-5" role="group" aria-label="일정 유형 표시">
          {TYPES.map((t) => {
            const meta = CALENDAR_TYPE_META[t];
            const Icon = meta.icon;
            const on = !hidden.includes(t);
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => setHidden((h) => (on ? [...h, t] : h.filter((x) => x !== t)))}
                className={cx(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-caption font-semibold transition-colors",
                  on ? cx(meta.bar, meta.text, "border-transparent") : "border-divider bg-surface text-fg-disabled line-through",
                )}
              >
                <Icon size={13} aria-hidden />
                {meta.label}
              </button>
            );
          })}
          <span className="ml-auto hidden items-center gap-1.5 text-caption text-fg-muted sm:inline-flex">
            <span className="inline-block h-3 w-5 rounded-sm border border-dashed border-point-strong" aria-hidden />
            확정 대기
          </span>
        </div>

        {data.loading ? (
          <LoadingRegion label="일정을 불러오는 중">
            <Skeleton className="m-4 h-[420px] rounded-md" />
          </LoadingRegion>
        ) : data.error || !data.data ? (
          <ErrorState title="일정을 불러오지 못했어요" onRetry={data.reload} />
        ) : view === "month" ? (
          <MonthGrid days={days} anchor={anchor} today={today} selected={selected} byDay={byDay} onSelect={setSelected} />
        ) : (
          <WeekList days={days} today={today} selected={selected} byDay={byDay} onSelect={setSelected} />
        )}
        {data.stale && <p className="border-t border-divider px-5 py-2 text-caption text-warning">최신 일정을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>}
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-h3">
            {formatDateKey(selected)}
            {selected === today && <span className="ml-2 text-caption font-semibold text-point-strong">오늘</span>}
          </h2>
          <Button size="sm" variant="ghost" leftIcon={<CalendarPlus size={15} />} onClick={() => setModal({ editing: null })}>
            이 날에 추가
          </Button>
        </div>
        {selectedEvents.length === 0 ? (
          <EmptyState title="이 날은 일정이 없어요" description="개인 일정을 추가하거나 재능 교환을 신청해 보세요." />
        ) : (
          <ul className="flex flex-col gap-2">
            {selectedEvents.map((e) => (
              <li key={e.id}>
                <EventDetailRow event={e} day={selected} onEdit={() => setModal({ editing: e })} onDelete={() => setDeleting(e)} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <PersonalEventModal open={modal !== null} onClose={() => setModal(null)} defaultDate={selected} editing={modal?.editing ?? null} onSaved={onSaved} />
      <ConfirmModal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        title="개인 일정을 삭제할까요?"
        description={deleting ? `'${deleting.title}' 일정이 캘린더에서 사라져요. 재능 교환·스터디·챌린지 일정에는 영향이 없어요.` : undefined}
        confirmText="삭제"
        danger
        loading={deleteBusy}
      />
    </div>
  );
}

/* ── 월간 ─────────────────────────────────────────────── */
function MonthGrid({
  days,
  anchor,
  today,
  selected,
  byDay,
  onSelect,
}: {
  days: string[];
  anchor: string;
  today: string;
  selected: string;
  byDay: Map<string, CalendarEvent[]>;
  onSelect: (d: string) => void;
}) {
  return (
    <div role="grid" aria-label="월간 일정">
      <div role="row" className="grid grid-cols-7 border-b border-divider bg-surface-muted">
        {WEEK.map((w, i) => (
          <div key={w} role="columnheader" className={cx("py-2 text-center text-caption font-semibold", i === 0 ? "text-error" : i === 6 ? "text-info" : "text-fg-muted")}>
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          const outside = d.slice(0, 7) !== anchor.slice(0, 7);
          const isSel = d === selected;
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              aria-selected={isSel}
              aria-label={`${formatDateKey(d)}${list.length ? `, 일정 ${list.length}개` : ""}`}
              onClick={() => onSelect(d)}
              className={cx(
                "flex min-h-16 flex-col gap-1 border-divider p-1.5 text-left align-top transition-colors md:min-h-28 md:p-2",
                i % 7 !== 6 && "border-r",
                i < 35 && "border-b",
                outside ? "bg-surface-muted/60" : "bg-surface",
                isSel ? "ring-2 ring-navy ring-inset" : "hover:bg-surface-hover",
              )}
            >
              <span
                className={cx(
                  "grid size-6 place-items-center rounded-full text-caption font-semibold",
                  d === today ? "bg-point text-white" : outside ? "text-fg-disabled" : i % 7 === 0 ? "text-error" : i % 7 === 6 ? "text-info" : "text-fg",
                )}
              >
                {Number(d.slice(8))}
              </span>
              {/* 모바일: 유형별 점 / md 이상: 제목 칩 3개까지 */}
              <span className="flex flex-wrap gap-0.5 md:hidden" aria-hidden>
                {[...new Set(list.map((e) => e.colorType))].map((t) => (
                  <span key={t} className={cx("size-1.5 rounded-full", CALENDAR_TYPE_META[t].dot)} />
                ))}
              </span>
              <span className="hidden min-w-0 flex-col gap-0.5 md:flex">
                {list.slice(0, 3).map((e) => (
                  <EventChip key={e.id} event={e} day={d} />
                ))}
                {list.length > 3 && <span className="px-1 text-[11px] font-semibold text-fg-muted">+{list.length - 3}개 더</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function EventChip({ event: e, day }: { event: CalendarEvent; day: string }) {
  const meta = CALENDAR_TYPE_META[e.colorType];
  const Icon = meta.icon;
  const checked = e.checkInDates?.includes(day);
  return (
    <span
      className={cx(
        "flex min-w-0 items-center gap-1 rounded-sm px-1 py-0.5 text-[11px] leading-tight font-semibold",
        meta.bar,
        meta.text,
        e.tentative && "border border-dashed border-current",
      )}
      title={`${meta.label} · ${e.title}`}
    >
      {checked ? <Check size={11} aria-hidden className="shrink-0" /> : <Icon size={11} aria-hidden className="shrink-0" />}
      {!e.allDay && <span className="shrink-0 tabular-nums">{kstTime(e.startAt)}</span>}
      <span className="truncate">{e.title}</span>
    </span>
  );
}

/* ── 주간 ─────────────────────────────────────────────── */
function WeekList({ days, today, selected, byDay, onSelect }: { days: string[]; today: string; selected: string; byDay: Map<string, CalendarEvent[]>; onSelect: (d: string) => void }) {
  return (
    <div className="grid grid-cols-1 divide-y divide-divider md:grid-cols-7 md:divide-x md:divide-y-0">
      {days.map((d, i) => {
        const list = byDay.get(d) ?? [];
        const isSel = d === selected;
        return (
          <div key={d} className={cx("flex min-h-0 flex-col md:min-h-80", isSel && "bg-point-soft/40")}>
            <button
              type="button"
              aria-pressed={isSel}
              onClick={() => onSelect(d)}
              className="flex items-center gap-2 px-3 py-2 text-left hover:bg-surface-hover md:flex-col md:gap-0.5 md:py-3"
            >
              <span className={cx("text-caption font-semibold", i === 0 ? "text-error" : i === 6 ? "text-info" : "text-fg-muted")}>{WEEK[i]}</span>
              <span className={cx("grid size-8 place-items-center rounded-full text-body-md font-bold", d === today && "bg-point text-white")}>{Number(d.slice(8))}</span>
              {list.length > 0 && <span className="ml-auto text-caption text-fg-muted md:hidden">{list.length}개</span>}
            </button>
            <ul className="flex flex-col gap-1 px-2 pb-2">
              {list.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => onSelect(d)} className="w-full text-left">
                    <EventChip event={e} day={d} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/* ── 선택한 날짜의 일정 ───────────────────────────────── */
function EventDetailRow({ event: e, day, onEdit, onDelete }: { event: CalendarEvent; day: string; onEdit: () => void; onDelete: () => void }) {
  const meta = CALENDAR_TYPE_META[e.colorType];
  const Icon = meta.icon;
  const status = eventStatusLabel(e);
  const start = e.startAt.slice(0, 10);
  const last = lastDayOf(e);
  const when = e.allDay
    ? start === last
      ? "종일"
      : `${formatDateKey(start)} ~ ${formatDateKey(last)} (종일)`
    : `${start !== day ? `${formatDateKey(start)} ` : ""}${kstTime(e.startAt)} ~ ${e.endAt.slice(0, 10) !== start ? `${formatDateKey(e.endAt.slice(0, 10))} ` : ""}${kstTime(e.endAt)}`;
  const checkedToday = e.checkInDates?.includes(day);
  return (
    <div className={cx("flex flex-col gap-2 rounded-md border-l-4 border-current px-4 py-3 sm:flex-row sm:items-center", meta.bar, meta.text, e.tentative && "border-dashed")}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon size={18} aria-hidden className="mt-0.5 shrink-0" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 text-caption font-semibold">
            <span>{meta.label}</span>
            {status && <span className="text-fg-muted">· {status}</span>}
            {e.role && <span className="text-fg-muted">· {e.role === "PROVIDER" ? "내가 제공" : "내가 이용"}</span>}
            {e.sourceType === "CHALLENGE" && <span className="text-fg-muted">· {checkedToday ? "이 날 인증 완료" : "이 날 인증 없음"}</span>}
          </div>
          <p className="font-semibold break-words text-fg">{e.title}</p>
          <p className="text-caption text-fg-secondary">{when}</p>
          {e.description && <p className="mt-0.5 text-caption break-words whitespace-pre-line text-fg-muted">{e.description}</p>}
        </div>
      </div>
      <div className="flex shrink-0 gap-1.5 self-end sm:self-center">
        {e.editable ? (
          <>
            <Button size="sm" variant="outline" leftIcon={<Pencil size={14} />} onClick={onEdit}>
              수정
            </Button>
            <Button size="sm" variant="ghost" leftIcon={<Trash2 size={14} />} onClick={onDelete}>
              삭제
            </Button>
          </>
        ) : (
          e.detailUrl && (
            <Link href={e.detailUrl} className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-caption font-semibold text-fg-secondary hover:bg-surface hover:text-fg">
              {e.sourceType === "BOOKING" ? "거래 상세" : "자세히"}
              <ArrowRight size={14} aria-hidden />
            </Link>
          )
        )}
      </div>
    </div>
  );
}
