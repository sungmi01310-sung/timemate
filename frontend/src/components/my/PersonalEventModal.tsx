"use client";

import { useState } from "react";
import { Button, Input, Modal, Select, Textarea } from "@/components/common";
import { calendarApi, type CalendarEvent, type PersonalEventInput, type PersonalEventSaved } from "@/lib/api/my";
import { ApiError } from "@/lib/api/client";
import { HALF_HOURS } from "@/lib/booking/policy";
import { addDaysKey, daysBetween } from "@/lib/my/calendarDate";
import { lastDayOf } from "@/lib/my/calendarMeta";

const TIME_OPTIONS = HALF_HOURS.slice(0, 48).map((t) => ({ value: t, label: t }));
const END_OPTIONS = HALF_HOURS.slice(1).map((t) => ({ value: t, label: t === "24:00" ? "24:00 (자정)" : t }));
const MAX_DAYS = 31;

interface Draft {
  title: string;
  description: string;
  allDay: boolean;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
}

const fromEvent = (e: CalendarEvent): Draft => ({
  title: e.title,
  description: e.description ?? "",
  allDay: e.allDay,
  startDate: e.startAt.slice(0, 10),
  endDate: e.allDay ? lastDayOf(e) : e.endAt.slice(0, 10),
  startTime: e.allDay ? "10:00" : e.startAt.slice(11, 16),
  endTime: e.allDay ? "11:00" : e.endAt.slice(11, 16) === "00:00" ? "24:00" : e.endAt.slice(11, 16),
});

/** "24:00" → 다음 날 00:00 으로 바꿔 KST ISO 문자열을 만든다 (서버가 UTC 로 저장) */
const kstIso = (date: string, time: string) => (time === "24:00" ? `${addDaysKey(date, 1)}T00:00:00+09:00` : `${date}T${time}:00+09:00`);

/**
 * 개인 일정 추가·수정 모달 — 저장 결과(겹치는 일정 포함)는 서버 응답으로만 판단한다.
 * 겹치는 일정이 있어도 저장은 되고, 안내만 한다.
 */
export function PersonalEventModal({
  open,
  onClose,
  defaultDate,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  defaultDate: string;
  editing: CalendarEvent | null;
  onSaved: (result: PersonalEventSaved, mode: "create" | "update") => void;
}) {
  return open ? <Form key={editing?.id ?? defaultDate} onClose={onClose} defaultDate={defaultDate} editing={editing} onSaved={onSaved} /> : null;
}

function Form({ onClose, defaultDate, editing, onSaved }: { onClose: () => void; defaultDate: string; editing: CalendarEvent | null; onSaved: (r: PersonalEventSaved, mode: "create" | "update") => void }) {
  const [d, setD] = useState<Draft>(() =>
    editing ? fromEvent(editing) : { title: "", description: "", allDay: false, startDate: defaultDate, endDate: defaultDate, startTime: "10:00", endTime: "11:00" },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const startIso = kstIso(d.startDate, d.startTime);
  const endIso = kstIso(d.endDate, d.endTime);
  const problem = !d.title.trim()
    ? "일정 제목을 입력해 주세요."
    : !d.startDate || !d.endDate
      ? "날짜를 선택해 주세요."
      : d.endDate < d.startDate
        ? "종료일은 시작일보다 빠를 수 없어요."
        : daysBetween(d.startDate, d.endDate) + 1 > MAX_DAYS
          ? `개인 일정은 ${MAX_DAYS}일까지 만들 수 있어요.`
          : !d.allDay && new Date(endIso) <= new Date(startIso)
            ? "종료 시간은 시작 시간보다 늦어야 해요."
            : null;

  const submit = async () => {
    if (problem || saving) return;
    setSaving(true);
    setError(null);
    const input: PersonalEventInput = d.allDay
      ? { title: d.title.trim(), description: d.description.trim() || undefined, allDay: true, startDate: d.startDate, endDate: d.endDate }
      : { title: d.title.trim(), description: d.description.trim() || undefined, allDay: false, startAt: startIso, endAt: endIso };
    try {
      const r = editing ? await calendarApi.update(editing.sourceId, input) : await calendarApi.create(input);
      onSaved(r, editing ? "update" : "create");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "일정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? "개인 일정 수정" : "개인 일정 추가"}
      description="재능 교환·스터디·챌린지 일정은 각 화면에서 관리돼요. 여기서는 나만의 일정을 기록해요."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            취소
          </Button>
          <Button onClick={() => void submit()} loading={saving} disabled={!!problem}>
            {editing ? "수정하기" : "추가하기"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input label="제목" required autoFocus maxLength={100} value={d.title} placeholder="예) 포트폴리오 정리" onChange={(e) => set("title", e.target.value)} />
        <label className="inline-flex w-fit items-center gap-2 text-body-sm font-medium">
          <input type="checkbox" className="size-4 accent-navy" checked={d.allDay} onChange={(e) => set("allDay", e.target.checked)} />
          종일
        </label>
        <div className="grid grid-cols-2 gap-3">
          <Input
            type="date"
            label="시작일"
            required
            value={d.startDate}
            onChange={(e) => {
              const v = e.target.value;
              setD((x) => ({ ...x, startDate: v, endDate: x.endDate < v ? v : x.endDate }));
            }}
          />
          <Input type="date" label="종료일" required min={d.startDate} value={d.endDate} onChange={(e) => set("endDate", e.target.value)} />
          {!d.allDay && (
            <>
              <Select label="시작 시간" options={TIME_OPTIONS} value={d.startTime} onChange={(e) => set("startTime", e.target.value)} />
              <Select label="종료 시간" options={END_OPTIONS} value={d.endTime} onChange={(e) => set("endTime", e.target.value)} />
            </>
          )}
        </div>
        <Textarea label="메모" rows={3} showCount maxLength={1000} value={d.description} onChange={(e) => set("description", e.target.value)} />
        {(error || (problem && d.title)) && (
          <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body-sm text-error">
            {error ?? problem}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
