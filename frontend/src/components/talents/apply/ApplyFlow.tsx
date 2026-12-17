"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { CalendarClock, CheckCircle2, FileQuestion, Info, Lock, MapPin, Monitor } from "lucide-react";
import { Badge, Button, EmptyState, ErrorState, Spinner, Textarea } from "@/components/common";
import { Calendar, TalentImage, type CalendarEvent } from "@/components/domain";
import { FormAlert, StepIndicator } from "@/components/auth/AuthUI";
import { ApiError } from "@/lib/api/client";
import { bookingApi, type BookingDetail } from "@/lib/api/bookings";
import { getTalentAvailability, getTalentDetail, type TalentDetailResponse, type TimeSlot } from "@/lib/api/talents";
import { BOOKING_STATUS_META, BOOKING_WINDOW_DAYS, MESSAGE_LIMITS, formatBookingRange, formatDateKey } from "@/lib/booking/policy";
import { cx } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { TRADE_MODE_LABEL } from "@/types";

const STEPS = ["일정 선택", "메시지 작성", "신청 확인"];

/** 오늘(KST)부터 예약 가능 기간 끝까지 — 서버가 범위를 다시 검증·보정한다 */
function fetchWindow(id: string) {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + BOOKING_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  return getTalentAvailability(id, { from: today, to: end });
}

/** 재능 신청 페이지 */
export function ApplyFlow() {
  const { id } = useParams<{ id: string }>();
  const detail = useAsync(() => getTalentDetail(id), [id]);

  let blocked: React.ReactNode = null;
  if (detail.loading) {
    blocked = (
      <div className="flex justify-center py-24 text-fg-muted">
        <Spinner size={28} label="재능 정보를 불러오는 중" />
      </div>
    );
  } else if (detail.error) {
    blocked = <ErrorState title="재능 정보를 불러오지 못했어요" onRetry={detail.reload} />;
  } else if (!detail.data || detail.data.status !== "ACTIVE") {
    blocked = <EmptyState icon={<FileQuestion size={24} />} title="신청할 수 없는 재능이에요" description="존재하지 않거나 비활성화된 재능이에요." action={<Button href="/talents">재능 찾기</Button>} />;
  } else if (detail.data.isOwner) {
    blocked = <EmptyState icon={<Lock size={24} />} title="내가 등록한 재능은 신청할 수 없어요" action={<Button href="/my/trades?box=received">받은 신청 보기</Button>} />;
  }

  return (
    <div className="page-container">
      {blocked ? <div className="rounded-lg border border-divider bg-surface">{blocked}</div> : <ApplyForm talent={detail.data!} />}
    </div>
  );
}

function ApplyForm({ talent }: { talent: TalentDetailResponse }) {
  const availability = useAsync(() => fetchWindow(talent.id), [talent.id]);
  const [step, setStep] = useState(0);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<TimeSlot | null>(null);
  const [message, setMessage] = useState("");
  const [meetingType, setMeetingType] = useState<"ONLINE" | "OFFLINE">("ONLINE");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<BookingDetail | null>(null);

  const days = availability.data?.days;
  const openDates = useMemo(() => new Set(days?.filter((d) => d.slots.some((s) => s.available)).map((d) => d.date)), [days]);
  const events: CalendarEvent[] = useMemo(() => [...openDates].map((d) => ({ date: d, tone: "available" as const })), [openDates]);
  const daySlots = days?.find((d) => d.date === date)?.slots ?? [];
  const messageLength = message.trim().length;
  const resolvedMode = talent.meetingType === "BOTH" ? meetingType : talent.meetingType;

  const submit = async () => {
    if (!slot) return;
    setSubmitting(true);
    setError(null);
    try {
      const booking = await bookingApi.create({
        talentId: Number(talent.id),
        startAt: slot.startAt,
        message: message.trim(),
        ...(talent.meetingType === "BOTH" ? { meetingType } : {}),
      });
      setDone(booking);
      window.scrollTo({ top: 0 });
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "신청하지 못했어요. 잠시 후 다시 시도해 주세요.";
      setError(msg);
      // 시간이 마감됐거나 일정이 바뀐 경우 → 최신 일정으로 다시 선택
      if (e instanceof ApiError && (e.status === 409 || e.status === 400)) {
        setSlot(null);
        setStep(0);
        availability.reload();
      }
    } finally {
      setSubmitting(false);
    }
  };

  /* ── 완료 (서버가 PENDING 으로 저장한 뒤에만) ── */
  if (done) {
    const meta = BOOKING_STATUS_META[done.status];
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-xl border border-divider bg-surface px-6 py-12 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 size={32} />
        </span>
        <h1 className="text-h1">신청이 접수되었어요</h1>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        <p className="text-fg-secondary">
          아직 예약이 확정된 것은 아니에요.
          <br />
          <strong>{done.provider.nickname}</strong>님이 수락하면 신청 관리에서 확인할 수 있어요.
        </p>
        <dl className="w-full rounded-lg bg-gray-100 p-4 text-left text-body-sm">
          <div className="flex justify-between gap-3 py-1">
            <dt className="text-fg-muted">재능</dt>
            <dd className="text-right font-semibold">{done.talent.title}</dd>
          </div>
          <div className="flex justify-between gap-3 py-1">
            <dt className="text-fg-muted">일정</dt>
            <dd className="text-right font-semibold">{formatBookingRange(done.startAt, done.endAt)}</dd>
          </div>
          <div className="flex justify-between gap-3 py-1">
            <dt className="text-fg-muted">필요 코인</dt>
            <dd className="text-right font-semibold">{done.requiredTimeCoin} TC (아직 차감되지 않음)</dd>
          </div>
        </dl>
        <div className="mt-2 flex w-full flex-col gap-2 sm:flex-row">
          <Button href="/my/trades?box=sent" fullWidth>
            보낸 신청 보기
          </Button>
          <Button href="/talents" variant="outline" fullWidth>
            다른 재능 둘러보기
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        <h1 className="mb-6 text-h1">재능 신청</h1>
        <StepIndicator steps={STEPS} current={step} label="재능 신청" />
        {error && (
          <div className="mb-4">
            <FormAlert>{error}</FormAlert>
          </div>
        )}

        <section className="rounded-xl border border-divider bg-surface p-5 md:p-7">
          {step === 0 && (
            <>
              <h2 className="text-h3">날짜와 시작 시간을 골라 주세요</h2>
              <p className="mt-1 mb-5 text-body-sm text-fg-muted">
                점이 있는 날짜에 신청할 수 있어요. 한 번에 {talent.hours}시간 진행돼요. (한국 시간 기준)
              </p>
              {availability.loading ? (
                <div className="flex justify-center py-16 text-fg-muted">
                  <Spinner label="예약 가능 일정을 불러오는 중" />
                </div>
              ) : availability.error ? (
                <ErrorState title="일정을 불러오지 못했어요" onRetry={availability.reload} />
              ) : openDates.size === 0 ? (
                <EmptyState icon={<CalendarClock size={24} />} title="지금은 신청 가능한 시간이 없어요" description={`앞으로 ${BOOKING_WINDOW_DAYS}일 안의 일정이 모두 마감되었어요.`} />
              ) : (
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <Calendar
                    value={date}
                    onChange={(d) => {
                      setDate(d);
                      setSlot(null);
                    }}
                    events={events}
                    minDate={availability.data?.from}
                    isDateDisabled={(d) => !openDates.has(d)}
                    initialMonth={availability.data?.from}
                  />
                  <div>
                    <h3 className="mb-3 text-h4">{date ? formatDateKey(date) : "날짜를 먼저 선택해 주세요"}</h3>
                    {date && (
                      <ul className="grid grid-cols-3 gap-2" aria-label="시작 시간">
                        {daySlots.map((s) => (
                          <li key={s.startAt}>
                            <button
                              type="button"
                              disabled={!s.available}
                              aria-pressed={slot?.startAt === s.startAt}
                              onClick={() => setSlot(s)}
                              className={cx(
                                "flex h-11 w-full flex-col items-center justify-center rounded-md border text-body-sm font-semibold transition-colors",
                                "disabled:cursor-not-allowed disabled:border-divider disabled:bg-gray-100 disabled:text-fg-disabled",
                                slot?.startAt === s.startAt ? "border-navy bg-navy text-white" : "border-border enabled:hover:border-navy",
                              )}
                            >
                              {s.time}
                              {!s.available && <span className="text-[11px] leading-none font-normal">마감</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {slot && <p className="mt-4 rounded-md bg-gray-100 px-3 py-2 text-body-sm">선택: <strong>{formatBookingRange(slot.startAt, slot.endAt)}</strong></p>}
                  </div>
                </div>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="text-h3">제공자에게 메시지를 남겨 주세요</h2>
              <p className="mt-1 mb-5 text-body-sm text-fg-muted">배우고 싶은 내용, 현재 수준 등을 알려 주면 수락에 도움이 돼요.</p>
              {talent.meetingType === "BOTH" && (
                <fieldset className="mb-5">
                  <legend className="mb-2 text-label">진행 방식</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(["ONLINE", "OFFLINE"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={meetingType === m}
                        onClick={() => setMeetingType(m)}
                        className={cx("flex items-center justify-center gap-1.5 rounded-md border p-3 font-semibold", meetingType === m ? "border-navy bg-gray-50" : "border-border hover:border-navy")}
                      >
                        {m === "ONLINE" ? <Monitor size={16} /> : <MapPin size={16} />}
                        {m === "ONLINE" ? "온라인" : `오프라인 · ${talent.region ?? ""}`}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              <Textarea
                label="신청 메시지"
                required
                rows={6}
                value={message}
                maxLength={MESSAGE_LIMITS[1]}
                showCount
                placeholder="예) 브이로그를 시작하려고 해요. 컷 편집 단축키 위주로 배우고 싶어요!"
                error={message && messageLength < MESSAGE_LIMITS[0] ? `${MESSAGE_LIMITS[0]}자 이상 입력해 주세요.` : undefined}
                onChange={(e) => setMessage(e.target.value)}
              />
            </>
          )}

          {step === 2 && slot && (
            <>
              <h2 className="mb-5 text-h3">신청 내용을 확인해 주세요</h2>
              <dl className="flex flex-col divide-y divide-divider text-body-sm">
                {[
                  ["재능", talent.title],
                  ["제공자", talent.provider.nickname],
                  ["일정", formatBookingRange(slot.startAt, slot.endAt, true)],
                  ["진행 방식", resolvedMode === "ONLINE" ? "온라인" : `오프라인 · ${talent.region ?? ""}`],
                  ["필요 코인", `${talent.requiredTimeCoin} TC`],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2.5">
                    <dt className="shrink-0 text-fg-muted">{k}</dt>
                    <dd className="text-right font-semibold">{v}</dd>
                  </div>
                ))}
                <div className="py-2.5">
                  <dt className="mb-1 text-fg-muted">메시지</dt>
                  <dd className="whitespace-pre-line text-fg-secondary">{message.trim()}</dd>
                </div>
              </dl>
              <p className="mt-4 flex items-start gap-1.5 rounded-md bg-info-soft px-3 py-2.5 text-caption text-info">
                <Info size={14} className="mt-px shrink-0" aria-hidden />
                신청하면 &ldquo;수락 대기&rdquo; 상태가 돼요. 제공자가 수락하면 내가 제공자가 수락하기 전까지는 예약이 확정되지 않으며, Time Coin 잔액 확인·차감은 아직 연결되지 않았어요.ldquo;거래 확정제공자가 수락하기 전까지는 예약이 확정되지 않으며, Time Coin 잔액 확인·차감은 아직 연결되지 않았어요.rdquo;을 눌러 필요한 코인을 잠그고 예약을 확정해요. 신청 단계에서는 코인이 움직이지 않아요.
              </p>
            </>
          )}

          <div className="mt-8 flex gap-2 border-t border-divider pt-5">
            {step > 0 && (
              <Button variant="secondary" onClick={() => setStep(step - 1)} disabled={submitting}>
                이전
              </Button>
            )}
            {step < 2 ? (
              <Button className="ml-auto" disabled={step === 0 ? !slot : messageLength < MESSAGE_LIMITS[0]} onClick={() => setStep(step + 1)}>
                다음
              </Button>
            ) : (
              <Button className="ml-auto" variant="accent" loading={submitting} onClick={submit}>
                신청하기
              </Button>
            )}
          </div>
        </section>
      </div>

      {/* 신청 대상 요약 */}
      <aside className="flex flex-col gap-3 rounded-xl border border-divider bg-surface p-5 lg:sticky lg:top-[calc(var(--header-h)+24px)]">
        <TalentImage src={talent.imageUrl} category={talent.category} className="aspect-[16/10] w-full rounded-md" />
        <p className="font-semibold">{talent.title}</p>
        <p className="text-body-sm text-fg-muted">
          {talent.provider.nickname} · {TRADE_MODE_LABEL[talent.mode]}
        </p>
        <p className="text-body-sm">
          {talent.hours}시간 · <strong className="text-point-strong">{talent.requiredTimeCoin} TC</strong>
        </p>
      </aside>
    </div>
  );
}
