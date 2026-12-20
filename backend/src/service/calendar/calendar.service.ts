import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingStatus, ChallengeParticipantStatus, MemberStatus, StudyGroupStatus, StudyMemberStatus, type PersonalSchedule } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  addDays,
  dateKeyToDbDate,
  dbDateToKey,
  diffDays,
  kstDateTimeToUtc,
  toKstIso,
  toKstParts,
  todayKst,
} from '../../common/util/kst-time.util.js';
import { CALENDAR_COLOR, CALENDAR_MAX_RANGE_DAYS, PERSONAL_EVENT_MAX_DAYS } from '../../config/calendar.constants.js';
import type { CalendarRangeQuery, PersonalEventDTO } from '../../domain/dto/calendar.dto.js';
import type { CalendarEventResponse, CalendarRangeResponse, PersonalEventSaveResponse } from '../../domain/response/calendar.response.js';

/** 캘린더에 보이는 예약 상태 — 신청 대기(PENDING)·거절·취소는 일정이 아니다 */
const BOOKING_ON_CALENDAR: BookingStatus[] = [
  BookingStatus.ACCEPTED,
  BookingStatus.CONFIRMED,
  BookingStatus.IN_PROGRESS,
  BookingStatus.COMPLETED,
  BookingStatus.DISPUTED,
];
const MEETING_LABEL = { ONLINE: '온라인', OFFLINE: '오프라인', BOTH: '온·오프라인' } as const;
const NICK = { select: { memberNickname: true, memberStatus: true } } as const;
const nickOf = (m: { memberNickname: string; memberStatus: MemberStatus }) => (m.memberStatus === MemberStatus.WITHDRAWN ? '탈퇴한 회원' : m.memberNickname);

/** 종일 일정: KST 시작일 00:00 ~ 마지막 날 다음 날 00:00 */
const allDayRange = (startKey: string, endKey: string) => ({ start: kstDateTimeToUtc(startKey, 0), end: kstDateTimeToUtc(addDays(endKey, 1), 0) });

/**
 * 통합 캘린더 — 재능 교환 예약·스터디 모임·챌린지·개인 일정을 하나의 CalendarEvent 모양으로 모아 보여준다.
 *
 * - 예약·모임·챌린지는 원래 테이블을 조회해서 바꿔 보낼 뿐 복제 저장하지 않는다 (원본이 바뀌면 캘린더도 바로 바뀐다)
 * - 캘린더에서 바꿀 수 있는 것은 개인 일정뿐이다. 예약을 지우거나 취소하는 API 는 여기 없다 → 거래 취소는 거래 화면의 기존 API 로만
 * - 대상 회원은 항상 JWT 의 회원 본인
 */
@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService) {}

  async range(memberId: number, q: CalendarRangeQuery, now = new Date()): Promise<CalendarRangeResponse> {
    const days = diffDays(q.startAt, q.endAt) + 1;
    if (days < 1) throw new BadRequestException('종료일은 시작일보다 빠를 수 없습니다.');
    if (days > CALENDAR_MAX_RANGE_DAYS) throw new BadRequestException(`한 번에 ${CALENDAR_MAX_RANGE_DAYS}일까지 조회할 수 있습니다.`);
    const { start, end } = allDayRange(q.startAt, q.endAt);
    return { startAt: q.startAt, endAt: q.endAt, events: await this.collect(memberId, start, end, now) };
  }

  /** [start, end) 와 겹치는 모든 일정 (시작 시간순) */
  async collect(memberId: number, start: Date, end: Date, now = new Date()): Promise<CalendarEventResponse[]> {
    const startKey = toKstParts(start).dateKey;
    const lastKey = toKstParts(new Date(end.getTime() - 1)).dateKey;
    const today = todayKst(now);

    const [bookings, groups, challenges, personal] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          OR: [{ providerId: memberId }, { requesterId: memberId }],
          status: { in: BOOKING_ON_CALENDAR },
          startAt: { lt: end },
          endAt: { gt: start },
        },
        select: {
          id: true, talentTitle: true, startAt: true, endAt: true, status: true, meetingType: true, location: true, providerId: true,
          provider: NICK, requester: NICK,
        },
      }),
      this.prisma.studyGroup.findMany({
        where: {
          status: { not: StudyGroupStatus.CANCELLED },
          startDate: { lte: dateKeyToDbDate(lastKey) },
          endDate: { gte: dateKeyToDbDate(startKey) },
          OR: [{ ownerId: memberId }, { members: { some: { memberId, status: StudyMemberStatus.APPROVED } } }],
        },
        select: { id: true, title: true, startDate: true, endDate: true, schedule: true, status: true, meetingType: true, location: true },
      }),
      this.prisma.challengeParticipant.findMany({
        where: {
          memberId,
          status: ChallengeParticipantStatus.ACTIVE,
          challenge: { startDate: { lte: dateKeyToDbDate(lastKey) }, endDate: { gte: dateKeyToDbDate(startKey) } },
        },
        select: {
          challenge: { select: { id: true, title: true, goal: true, startDate: true, endDate: true } },
          checkIns: { where: { checkInDate: { gte: dateKeyToDbDate(startKey), lte: dateKeyToDbDate(lastKey) } }, select: { checkInDate: true } },
        },
      }),
      this.prisma.personalSchedule.findMany({ where: { memberId, startAt: { lt: end }, endAt: { gt: start } } }),
    ]);

    const events: CalendarEventResponse[] = [
      ...bookings.map((b): CalendarEventResponse => {
        const isProvider = b.providerId === memberId;
        const counterpart = nickOf(isProvider ? b.requester : b.provider);
        const place = b.location ? `${MEETING_LABEL[b.meetingType]} · ${b.location}` : MEETING_LABEL[b.meetingType];
        return {
          id: `BOOKING-${b.id}`,
          sourceId: b.id,
          sourceType: 'BOOKING',
          title: b.talentTitle,
          description: `${counterpart}님과 · ${place}`,
          startAt: toKstIso(b.startAt),
          endAt: toKstIso(b.endAt),
          allDay: false,
          status: b.status,
          colorType: CALENDAR_COLOR.BOOKING,
          detailUrl: `/my/trades/${b.id}`,
          editable: false,
          tentative: b.status === BookingStatus.ACCEPTED,
          role: isProvider ? 'PROVIDER' : 'REQUESTER',
          counterpartNickname: counterpart,
        };
      }),
      // 모임: 날짜만 있고 시각은 자유 문구(schedule)라서 임의 시각을 만들지 않고 기간 전체를 종일 일정으로 보여준다
      ...groups.map((g): CalendarEventResponse => {
        const r = allDayRange(dbDateToKey(g.startDate), dbDateToKey(g.endDate));
        return {
          id: `STUDY_GROUP-${g.id}`,
          sourceId: g.id,
          sourceType: 'STUDY_GROUP',
          title: g.title,
          description: [g.schedule, g.location ? `${MEETING_LABEL[g.meetingType]} · ${g.location}` : MEETING_LABEL[g.meetingType]].join(' · '),
          startAt: toKstIso(r.start),
          endAt: toKstIso(r.end),
          allDay: true,
          status: g.status,
          colorType: CALENDAR_COLOR.STUDY_GROUP,
          detailUrl: `/community/groups/${g.id}`,
          editable: false,
        };
      }),
      ...challenges.map(({ challenge: c, checkIns }): CalendarEventResponse => {
        const s = dbDateToKey(c.startDate);
        const e = dbDateToKey(c.endDate);
        const r = allDayRange(s, e);
        return {
          id: `CHALLENGE-${c.id}`,
          sourceId: c.id,
          sourceType: 'CHALLENGE',
          title: c.title,
          description: c.goal,
          startAt: toKstIso(r.start),
          endAt: toKstIso(r.end),
          allDay: true,
          status: today < s ? 'UPCOMING' : today > e ? 'ENDED' : 'ONGOING',
          colorType: CALENDAR_COLOR.CHALLENGE,
          detailUrl: `/community/challenges/${c.id}`,
          editable: false,
          checkInDates: checkIns.map((ci) => dbDateToKey(ci.checkInDate)).sort(),
        };
      }),
      ...personal.map((p) => this.toEvent(p)),
    ];
    return events.sort((a, b) => a.startAt.localeCompare(b.startAt) || Number(b.allDay) - Number(a.allDay) || a.id.localeCompare(b.id));
  }

  // ───────────── 개인 일정 (본인 것만 생성·수정·삭제) ─────────────

  async createPersonal(memberId: number, dto: PersonalEventDTO): Promise<PersonalEventSaveResponse> {
    const data = this.normalize(dto);
    const saved = await this.prisma.personalSchedule.create({ data: { memberId, ...data } });
    return { event: this.toEvent(saved), overlaps: await this.overlaps(memberId, saved) };
  }

  async updatePersonal(memberId: number, id: number, dto: PersonalEventDTO): Promise<PersonalEventSaveResponse> {
    const data = this.normalize(dto);
    // where 에 memberId 를 함께 넣어 남의 일정은 "없는 일정"으로 처리한다
    const { count } = await this.prisma.personalSchedule.updateMany({ where: { id, memberId }, data });
    if (count === 0) throw new NotFoundException('일정을 찾을 수 없습니다.');
    const saved = await this.prisma.personalSchedule.findUniqueOrThrow({ where: { id } });
    return { event: this.toEvent(saved), overlaps: await this.overlaps(memberId, saved) };
  }

  async deletePersonal(memberId: number, id: number): Promise<{ id: number }> {
    const { count } = await this.prisma.personalSchedule.deleteMany({ where: { id, memberId } });
    if (count === 0) throw new NotFoundException('일정을 찾을 수 없습니다.');
    return { id };
  }

  /** 시간이 겹치는 다른 시간 일정 (종일인 모임·챌린지 기간은 제외) — 저장을 막지 않고 안내만 한다 */
  private async overlaps(memberId: number, saved: PersonalSchedule) {
    const all = await this.collect(memberId, saved.startAt, saved.endAt);
    const selfId = `PERSONAL-${saved.id}`;
    return all.filter((e) => !e.allDay && e.id !== selfId);
  }

  private normalize(dto: PersonalEventDTO) {
    let startAt: Date;
    let endAt: Date;
    if (dto.allDay) {
      if (!dto.startDate || !dto.endDate) throw new BadRequestException('종일 일정은 시작일과 종료일이 필요합니다.');
      const days = diffDays(dto.startDate, dto.endDate) + 1;
      if (days < 1) throw new BadRequestException('종료일은 시작일보다 빠를 수 없습니다.');
      if (days > PERSONAL_EVENT_MAX_DAYS) throw new BadRequestException(`개인 일정은 ${PERSONAL_EVENT_MAX_DAYS}일까지 만들 수 있습니다.`);
      ({ start: startAt, end: endAt } = allDayRange(dto.startDate, dto.endDate));
    } else {
      startAt = new Date(dto.startAt!);
      endAt = new Date(dto.endAt!);
      if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) throw new BadRequestException('시간 형식이 올바르지 않습니다.');
      if (endAt <= startAt) throw new BadRequestException('종료 시간은 시작 시간보다 늦어야 합니다.');
      if (endAt.getTime() - startAt.getTime() > PERSONAL_EVENT_MAX_DAYS * 86_400_000) {
        throw new BadRequestException(`개인 일정은 ${PERSONAL_EVENT_MAX_DAYS}일까지 만들 수 있습니다.`);
      }
    }
    return { title: dto.title, description: dto.description || null, allDay: dto.allDay, startAt, endAt };
  }

  private toEvent(p: PersonalSchedule): CalendarEventResponse {
    return {
      id: `PERSONAL-${p.id}`,
      sourceId: p.id,
      sourceType: 'PERSONAL',
      title: p.title,
      description: p.description,
      startAt: toKstIso(p.startAt),
      endAt: toKstIso(p.endAt),
      allDay: p.allDay,
      status: 'SCHEDULED',
      colorType: CALENDAR_COLOR.PERSONAL,
      detailUrl: null,
      editable: true,
    };
  }
}
