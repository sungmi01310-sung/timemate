"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, CalendarClock, Check, FileQuestion, Info, Lock, MapPin, Monitor } from "lucide-react";
import { Avatar, Button, EmptyState, ErrorState, Spinner, Textarea } from "@/components/common";
import { Calendar, TalentImage, type CalendarEvent } from "@/components/domain";
import { FormAlert } from "@/components/auth/AuthUI";
import { ApiError } from "@/lib/api/client";
import { bookingApi, type BookingDetail } from "@/lib/api/bookings";
import { calendarApi } from "@/lib/api/my";
import { getTalentAvailability, getTalentDetail, type TalentDetailResponse, type TimeSlot } from "@/lib/api/talents";
import { BOOKING_STATUS_META, BOOKING_WINDOW_DAYS, MESSAGE_LIMITS, formatBookingRange, formatDateKey } from "@/lib/booking/policy";
import { cx } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { useAuthStore } from "@/store/authStore";
import { useWallet } from "@/store/walletStore";
import { TRADE_MODE_LABEL } from "@/types";

const STEPS = ["일정 선택", "방식·메시지", "신청 확인", "신청 완료"];

/** 오늘(KST)부터 예약 가능 기간 끝까지 — 서버가 범위를 다시 검증·보정한다 */
function windowRange() {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + BOOKING_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  return { from: today, to: end };
}

const kstTime = (iso: string) => iso.slice(11, 16);
const kstDate = (iso: string) => iso.slice(0, 10);

/** 재능 신청 페이지 */
export function ApplyFlow() {
  const { id } = useParams<{ id: string }>();
  const detail = useAsync(() => getTalentDetail(id), [id]);

  let blocked: ReactNode = null;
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
    blocked = <EmptyState icon={<Lock size={24} />} title="내가 등록한 재능은 신청할 수 없어요" action={<Button href="/my/trades?tab=received">받은 신청 보기</Button>} />;
  }

  // 서비스 영역(회색 배경) 안에서도 흰 바탕으로 — 위·아래 기본 여백을 덮는다
  return (
    <div className="-mt-6 -mb-16 bg-surface pt-6 pb-16 md:-mt-8 md:pt-8 lg:-mt-10 lg:pt-10">
      <div className="page-container">{blocked ? <div className="rounded-md bg-gray-100 py-4">{blocked}</div> : <ApplyForm talent={detail.data!} />}</div>
    </div>
  );
}

function ApplyForm({ talent }: { talent: TalentDetailResponse }) {
  const user = useAuthStore((s) => s.user);
  const wallet = useWallet(user?.id);
  const [range] = useState(windowRange); // 첫 렌더의 기간을 고정 (다시 그려도 요청이 반복되지 않게)
  const availability = useAsync(() => getTalentAvailability(talent.id, range), [talent.id, range]);
  // 내 기존 일정 (예약·모임·챌린지·개인 일정) — 겹치는 시간을 피할 수 있게 참고용으로 보여 준다
  const mine = useAsync(() => calendarApi.range(range.from, range.to), [range]);
  const [step, setStep] = useState(0);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<TimeSlot | null>(null);
  const [message, setMessage] = useState("");
  const [meetingType, setMeetingType] = useState<"ONLINE" | "OFFLINE">("ONLINE");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);
  const [done, setDone] = useState<BookingDetail | null>(null);

  const days = availability.data?.days;
  const openDates = useMemo(() => new Set(days?.filter((d) => d.slots.some((s) => s.available)).map((d) => d.date)), [days]);
  const myDates = useMemo(() => new Set((mine.data?.events ?? []).map((e) => kstDate(e.startAt))), [mine.data]);
  const events: CalendarEvent[] = useMemo(
    () => [...[...openDates].map((d) => ({ date: d, tone: "available" as const })), ...[...myDates].map((d) => ({ date: d, tone: "scheduled" as const }))],
    [openDates, myDates],
  );
  const daySlots = days?.find((d) => d.date === date)?.slots ?? [];
  const myDayEvents = (mine.data?.events ?? []).filter((e) => date && kstDate(e.startAt) === date);
  const messageLength = message.trim().length;
  const resolvedMode = talent.meetingType === "BOTH" ? meetingType : talent.meetingType;
  const short = wallet.ready ? Math.max(0, talent.requiredTimeCoin - wallet.available) : 0;

  const canNext = step === 0 ? !!slot : messageLength >= MESSAGE_LIMITS[0];

  const submit = async () => {
    if (!slot || lock.current) return; // 중복 클릭 방지
    lock.current = true;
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
      lock.current = false;
      setSubmitting(false);
    }
  };

  /* ── 완료 (서버가 PENDING 으로 저장한 뒤에만) ── */
  if (done) return <ApplyDone booking={done} />;

  const action = (
    <div className="flex gap-2">
      {step > 0 && (
        <Button variant="secondary" size="lg" onClick={() => setStep(step - 1)} disabled={submitting}>
          이전
        </Button>
      )}
      {step < 2 ? (
        <Button size="lg" fullWidth disabled={!canNext} onClick={() => setStep(step + 1)}>
          {step === 0 ? "다음 · 메시지 작성" : "다음 · 신청 확인"}
        </Button>
      ) : (
        <Button variant="accent" size="lg" fullWidth loading={submitting} disabled={submitting} onClick={submit}>
          {submitting ? "신청하는 중…" : "신청하기"}
        </Button>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <Link href={`/talents/${talent.id}`} className="inline-flex items-center gap-1.5 rounded-sm text-body-sm font-semibold text-fg-muted hover:text-fg">
        <ArrowLeft size={16} aria-hidden />
        재능 상세로
      </Link>
      <h1 className="mt-4 text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-bold tracking-[-0.035em]">재능 신청</h1>
      <FlowSteps steps={STEPS} current={step} label="재능 신청" />

      <div className="mt-8 grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14">
        <div className="min-w-0">
          {error && (
            <div className="mb-6">
              <FormAlert>{error}</FormAlert>
            </div>
          )}

          {step === 0 && (
            <section aria-labelledby="pick-title">
              <h2 id="pick-title" className="text-[22px] font-bold tracking-[-0.02em]">
                날짜와 시작 시간을 골라 주세요
              </h2>
              <p className="mt-1.5 mb-6 text-body-sm text-fg-muted">
                파란 점이 있는 날짜에 신청할 수 있어요. 한 번에 {talent.hours}시간 진행돼요. (한국 시간 기준, 앞으로 {BOOKING_WINDOW_DAYS}일)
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
                <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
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
                    <h3 className="mb-3 text-body-lg font-bold">{date ? formatDateKey(date) : "날짜를 먼저 선택해 주세요"}</h3>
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
                                "flex h-12 w-full flex-col items-center justify-center rounded-sm text-body-sm font-semibold tabular-nums transition-colors",
                                "disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-fg-disabled disabled:line-through",
                                slot?.startAt === s.startAt ? "bg-point text-white" : "bg-sky-tint text-fg enabled:hover:bg-point-soft enabled:hover:text-point-strong",
                              )}
                            >
                              {s.time}
                              {!s.available && <span className="text-[11px] leading-none font-normal no-underline">마감</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {date && (
                      <div className="mt-6 border-t border-divider pt-4">
                        <p className="text-caption font-bold text-fg-muted">이 날 나의 다른 일정</p>
                        {mine.error ? (
                          <p className="mt-1.5 text-body-sm text-fg-muted">내 일정을 불러오지 못했어요.</p>
                        ) : myDayEvents.length === 0 ? (
                          <p className="mt-1.5 text-body-sm text-fg-muted">{mine.loading ? "확인하는 중…" : "겹치는 일정이 없어요."}</p>
                        ) : (
                          <ul className="mt-2 flex flex-col gap-1.5">
                            {myDayEvents.map((e) => (
                              <li key={e.id} className="flex items-center gap-2 text-body-sm">
                                <span className="w-24 shrink-0 font-semibold text-fg tabular-nums">{e.allDay ? "종일" : `${kstTime(e.startAt)}~${kstTime(e.endAt)}`}</span>
                                <span className="truncate text-fg-secondary">{e.title}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {step === 1 && (
            <section aria-labelledby="msg-title">
              <h2 id="msg-title" className="text-[22px] font-bold tracking-[-0.02em]">
                진행 방식과 메시지
              </h2>
              <p className="mt-1.5 mb-6 text-body-sm text-fg-muted">배우고 싶은 내용, 현재 수준 등을 알려 주면 수락에 도움이 돼요.</p>
              <fieldset className="mb-6">
                <legend className="mb-2.5 text-body-sm font-bold">거래 방식</legend>
                {talent.meetingType === "BOTH" ? (
                  <div className="grid grid-cols-2 gap-2">
                    {(["ONLINE", "OFFLINE"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={meetingType === m}
                        onClick={() => setMeetingType(m)}
                        className={cx(
                          "flex items-center justify-center gap-1.5 rounded-sm p-3.5 font-semibold transition-colors",
                          meetingType === m ? "bg-point text-white" : "bg-gray-100 text-fg-secondary hover:bg-gray-200",
                        )}
                      >
                        {m === "ONLINE" ? <Monitor size={16} /> : <MapPin size={16} />}
                        {m === "ONLINE" ? "온라인" : `오프라인 · ${talent.region ?? ""}`}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="inline-flex items-center gap-1.5 rounded-sm bg-gray-100 px-3.5 py-2.5 text-body-md font-semibold">
                    {talent.meetingType === "OFFLINE" ? <MapPin size={16} aria-hidden /> : <Monitor size={16} aria-hidden />}
                    {talent.meetingType === "OFFLINE" ? `오프라인 · ${talent.region ?? ""}` : "온라인"}
                    <span className="font-normal text-fg-muted">(이 재능은 한 가지 방식만 가능해요)</span>
                  </p>
                )}
              </fieldset>
              <Textarea
                label="신청 메시지"
                required
                rows={7}
                value={message}
                maxLength={MESSAGE_LIMITS[1]}
                showCount
                placeholder="예) 브이로그를 시작하려고 해요. 컷 편집 단축키 위주로 배우고 싶어요!"
                error={message && messageLength < MESSAGE_LIMITS[0] ? `${MESSAGE_LIMITS[0]}자 이상 입력해 주세요.` : undefined}
                onChange={(e) => setMessage(e.target.value)}
              />
            </section>
          )}

          {step === 2 && slot && (
            <section aria-labelledby="check-title">
              <h2 id="check-title" className="text-[22px] font-bold tracking-[-0.02em]">
                신청 내용을 확인해 주세요
              </h2>
              <dl className="mt-6 divide-y divide-divider border-y border-fg text-body-md">
                {[
                  ["재능", talent.title],
                  ["제공자", talent.provider.nickname],
                  ["일정", formatBookingRange(slot.startAt, slot.endAt, true)],
                  ["거래 방식", resolvedMode === "ONLINE" ? "온라인" : `오프라인 · ${talent.region ?? ""}`],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-3.5">
                    <dt className="shrink-0 text-fg-muted">{k}</dt>
                    <dd className="text-right font-semibold">{v}</dd>
                  </div>
                ))}
                <div className="py-3.5">
                  <dt className="mb-1.5 text-fg-muted">메시지</dt>
                  <dd className="whitespace-pre-line text-fg-secondary">{message.trim()}</dd>
                </div>
              </dl>

              <CoinCheck required={talent.requiredTimeCoin} wallet={wallet} short={short} className="mt-8" />
            </section>
          )}

        </div>

        {/* ── 신청 요약 (PC sticky) ── */}
        <aside aria-label="신청 요약" className="flex flex-col rounded-lg bg-gray-100 p-6 lg:sticky lg:top-[calc(var(--header-h)+24px)]">
          <div className="flex gap-4 lg:flex-col">
            <TalentImage
              src={talent.imageUrl}
              category={talent.category} seed={talent.id}
              className="aspect-[4/3] w-28 shrink-0 rounded-md bg-pastel! lg:w-full"
              iconClassName="size-8 lg:size-12"
            />
            <div className="min-w-0">
              <p className="line-clamp-2 font-bold tracking-[-0.02em] lg:text-[18px]">{talent.title}</p>
              <p className="mt-1.5 flex items-center gap-1.5 text-body-sm text-fg-secondary">
                <Avatar name={talent.provider.nickname} src={talent.provider.avatarUrl} size={20} />
                {talent.provider.nickname} · {TRADE_MODE_LABEL[talent.mode]}
              </p>
            </div>
          </div>
          <dl className="mt-5 divide-y divide-divider border-y border-divider text-body-sm">
            <SumRow label="예약 날짜">{slot ? formatDateKey(kstDate(slot.startAt), true) : <span className="text-fg-disabled">선택 전</span>}</SumRow>
            <SumRow label="예정 거래 시간">{slot ? `${kstTime(slot.startAt)} ~ ${kstTime(slot.endAt)} (${talent.hours}시간)` : <span className="text-fg-disabled">선택 전</span>}</SumRow>
            <SumRow label="필요 Time Coin">
              <span className="text-point">{talent.requiredTimeCoin} TC</span>
            </SumRow>
            <SumRow label="현재 사용 가능">{wallet.ready ? `${wallet.available} TC` : wallet.error ? "불러오지 못함" : "…"}</SumRow>
            <SumRow label="확정 후 예상 잔액">
              {wallet.ready ? <span className={short > 0 ? "text-error" : undefined}>{wallet.available - talent.requiredTimeCoin} TC</span> : "…"}
            </SumRow>
          </dl>
          <p className="mt-3 text-caption text-fg-muted">신청할 때는 코인이 움직이지 않아요. 제공자 수락 후 내가 거래를 확정할 때 잠겨요.</p>
          <div className="mt-5 hidden lg:block">{action}</div>
        </aside>
      </div>

      {/* 모바일·태블릿: 요약 아래 버튼 (PC 는 오른쪽 요약 안에) */}
      <div className="mt-6 lg:hidden">{action}</div>
    </div>
  );
}

function SumRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  );
}

/** 코인 확인 — 잔액은 서버 지갑 값만 쓰고, 여기서 바꾸지 않는다 */
function CoinCheck({ required, wallet, short, className }: { required: number; wallet: ReturnType<typeof useWallet>; short: number; className?: string }) {
  return (
    <div className={cx("rounded-lg bg-sky-tint p-6", className)}>
      <h3 className="flex items-center gap-2 text-body-md font-bold">
        <Lock size={16} className="text-point" aria-hidden />
        Time Coin 확인
      </h3>
      <dl className="mt-4 grid grid-cols-3 gap-4">
        <div>
          <dt className="text-caption text-fg-muted">필요 코인</dt>
          <dd className="mt-1 text-[24px] font-bold tracking-[-0.03em] text-point tabular-nums">{required}</dd>
        </div>
        <div>
          <dt className="text-caption text-fg-muted">현재 사용 가능</dt>
          <dd className="mt-1 text-[24px] font-bold tracking-[-0.03em] tabular-nums">{wallet.ready ? wallet.available : "–"}</dd>
        </div>
        <div>
          <dt className="text-caption text-fg-muted">확정 시 잠금 후</dt>
          <dd className={cx("mt-1 text-[24px] font-bold tracking-[-0.03em] tabular-nums", short > 0 && "text-error")}>{wallet.ready ? wallet.available - required : "–"}</dd>
        </div>
      </dl>
      {short > 0 && (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-sm bg-warning-soft px-3.5 py-2.5 text-body-sm text-warning">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          지금은 {short} TC 가 부족해요. 신청은 할 수 있지만, 제공자가 수락한 뒤 거래를 확정할 때 코인이 충분해야 해요.
        </p>
      )}
      <ul className="mt-4 flex flex-col gap-1.5 text-caption text-fg-secondary">
        <li className="flex gap-1.5">
          <Info size={13} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
          신청하면 &lsquo;수락 대기&rsquo;가 돼요. 제공자가 수락하기 전까지는 예약이 확정되지 않으며, 이때는 코인이 움직이지 않아요.
        </li>
        <li className="flex gap-1.5">
          <Info size={13} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
          제공자가 수락하면 내가 &lsquo;거래 확정&rsquo;을 눌러 필요한 코인을 잠그고 예약을 확정해요.
        </li>
        <li className="flex gap-1.5">
          <Info size={13} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
          시작 전에 취소하면 잠긴 코인은 그대로 돌아와요. Time Coin 은 현금이 아닌 서비스 안의 시간 교환 포인트예요.
        </li>
      </ul>
    </div>
  );
}

/** 신청 완료 — 서버 응답(PENDING)을 받은 뒤에만 보여 준다 */
function ApplyDone({ booking }: { booking: BookingDetail }) {
  const meta = BOOKING_STATUS_META[booking.status];
  const flow = ["신청 대기", "제공자 수락", "거래 확정 · 코인 잠금", "재능 교환", "양쪽 완료 확인", "정산 완료"];
  return (
    <div className="mx-auto max-w-2xl">
      <FlowSteps steps={STEPS} current={3} label="재능 신청" />
      <div className="mt-10 flex flex-col items-center text-center">
        <span className="flex size-20 items-center justify-center rounded-full bg-[linear-gradient(140deg,#60b8f2,#3867ed)] text-white intro">
          <Check size={38} strokeWidth={2.5} aria-hidden />
        </span>
        <p className="mt-6 text-body-sm font-bold text-point">현재 상태 · {meta.label}</p>
        <h1 className="mt-2 text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-[-0.035em]">신청이 접수되었어요</h1>
        <p className="mt-3 text-fg-secondary break-keep">
          아직 예약이 확정된 것은 아니에요. <strong className="text-fg">{booking.provider.nickname}</strong>님이 수락하면 알림으로 알려 드려요.
        </p>
      </div>

      <dl className="mt-8 divide-y divide-divider border-y border-fg text-body-md">
        <div className="flex justify-between gap-3 py-3">
          <dt className="text-fg-muted">재능</dt>
          <dd className="text-right font-semibold">{booking.talent.title}</dd>
        </div>
        <div className="flex justify-between gap-3 py-3">
          <dt className="text-fg-muted">일정</dt>
          <dd className="text-right font-semibold">{formatBookingRange(booking.startAt, booking.endAt)}</dd>
        </div>
        <div className="flex justify-between gap-3 py-3">
          <dt className="text-fg-muted">필요 코인</dt>
          <dd className="text-right font-semibold">
            {booking.requiredTimeCoin} TC <span className="font-normal text-fg-muted">(아직 잠기지 않음)</span>
          </dd>
        </div>
      </dl>

      <section aria-labelledby="next-title" className="mt-10">
        <h2 id="next-title" className="text-body-md font-bold">
          앞으로 이렇게 진행돼요
        </h2>
        <ol className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {flow.map((f, i) => (
            <li key={f} className={cx("flex items-center gap-2 text-body-sm", i === 0 ? "font-bold text-point" : "text-fg-muted")}>
              <span className={cx("flex size-6 shrink-0 items-center justify-center rounded-full text-caption font-bold", i === 0 ? "bg-point text-white" : "bg-gray-100")}>{i + 1}</span>
              {f}
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-10 flex flex-col gap-2 sm:flex-row">
        <Button href={`/my/trades/${booking.id}`} size="lg" fullWidth>
          거래 상세 보기
        </Button>
        <Button href="/my/trades?tab=sent" variant="outline" size="lg" fullWidth>
          보낸 신청 보기
        </Button>
      </div>
    </div>
  );
}

/** 신청 진행 표시 (재능 신청 전용 — 다른 화면의 StepIndicator 는 그대로 둔다) */
function FlowSteps({ steps, current, label }: { steps: string[]; current: number; label: string }) {
  return (
    <ol className="mt-6 grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label={`${label} ${steps.length}단계 중 ${current + 1}단계`}>
      {steps.map((s, i) => {
        const doneStep = i < current;
        const active = i === current;
        return (
          <li key={s} className="flex min-w-0 flex-col gap-2.5" aria-current={active ? "step" : undefined}>
            <span className="relative h-0.5 overflow-hidden rounded-full bg-gray-200">
              <span className={cx("absolute inset-0 origin-left bg-point transition-transform duration-500", doneStep || active ? "scale-x-100" : "scale-x-0")} />
            </span>
            <span className={cx("flex items-center gap-1.5 text-caption font-semibold", active ? "text-fg" : doneStep ? "text-point" : "text-fg-disabled")}>
              <span className="tabular-nums">{doneStep ? <Check size={13} strokeWidth={3} aria-hidden /> : String(i + 1).padStart(2, "0")}</span>
              <span className="hidden truncate sm:inline">{s}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
