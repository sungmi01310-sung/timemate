import { Injectable } from '@nestjs/common';
import { MemberStatus, TalentStatus, type Prisma } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';
import { ACTIVE_BOOKING_STATUSES } from '../../config/booking.constants.js';

/** 목록 카드에 필요한 관계 */
export const TALENT_SUMMARY_INCLUDE = {
  provider: { select: { id: true, memberNickname: true, memberProfile: true, memberIntroduction: true, preference: { select: { profileVisibility: true } } } },
  _count: { select: { bookings: true } },
} satisfies Prisma.TalentInclude;

/** 상세에 필요한 관계 */
export const TALENT_DETAIL_INCLUDE = {
  ...TALENT_SUMMARY_INCLUDE,
  availability: { where: { isActive: true }, orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }] },
  blockedDates: { orderBy: { date: 'asc' } },
} satisfies Prisma.TalentInclude;

export type TalentWithSummary = Prisma.TalentGetPayload<{ include: typeof TALENT_SUMMARY_INCLUDE }>;
export type TalentWithDetail = Prisma.TalentGetPayload<{ include: typeof TALENT_DETAIL_INCLUDE }>;

export interface AvailabilityRow {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
}

/** 공개 목록에 노출되는 재능 = ACTIVE 재능 + 활동 중인 회원 */
export const PUBLIC_TALENT_WHERE = {
  status: TalentStatus.ACTIVE,
  provider: { memberStatus: MemberStatus.ACTIVE },
} satisfies Prisma.TalentWhereInput;

/**
 * 재능 Repository — Prisma 쿼리만 담당 (검증·권한은 TalentService)
 */
@Injectable()
export class TalentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 재능 + 주간 가능 시간 + 불가 날짜를 한 트랜잭션으로 생성 */
  create(
    providerId: number,
    data: Omit<Prisma.TalentUncheckedCreateInput, 'providerId'>,
    availability: AvailabilityRow[],
    blockedDates: Date[],
  ) {
    return this.prisma.talent.create({
      data: {
        ...data,
        providerId,
        availability: { create: availability },
        blockedDates: { create: blockedDates.map((date) => ({ date })) },
      },
      include: TALENT_DETAIL_INCLUDE,
    });
  }

  /** 수정 — availability / blockedDates 를 보냈으면 전체 교체 */
  update(id: number, data: Prisma.TalentUncheckedUpdateInput, availability?: AvailabilityRow[], blockedDates?: Date[]) {
    return this.prisma.$transaction(async (tx) => {
      if (availability) {
        await tx.talentAvailability.deleteMany({ where: { talentId: id } });
        await tx.talentAvailability.createMany({ data: availability.map((a) => ({ ...a, talentId: id })) });
      }
      if (blockedDates) {
        await tx.talentBlockedDate.deleteMany({ where: { talentId: id } });
        await tx.talentBlockedDate.createMany({ data: blockedDates.map((date) => ({ date, talentId: id })) });
      }
      return tx.talent.update({ where: { id }, data, include: TALENT_DETAIL_INCLUDE });
    });
  }

  findDetailById(id: number) {
    return this.prisma.talent.findUnique({ where: { id }, include: TALENT_DETAIL_INCLUDE });
  }

  findOwnerAndStatus(id: number) {
    return this.prisma.talent.findUnique({
      where: { id },
      select: { id: true, providerId: true, status: true, imageUrl: true, meetingType: true, location: true, durationMinutes: true },
    });
  }

  updateImage(id: number, imageUrl: string | null) {
    return this.prisma.talent.update({ where: { id }, data: { imageUrl }, include: TALENT_DETAIL_INCLUDE });
  }

  setStatus(id: number, status: TalentStatus) {
    return this.prisma.talent.update({ where: { id }, data: { status }, include: TALENT_DETAIL_INCLUDE });
  }

  deactivate(id: number) {
    return this.prisma.talent.update({ where: { id }, data: { status: TalentStatus.INACTIVE } });
  }

  async search(where: Prisma.TalentWhereInput, orderBy: Prisma.TalentOrderByWithRelationInput[], skip: number, take: number) {
    const fullWhere = { AND: [PUBLIC_TALENT_WHERE, where] };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.talent.findMany({ where: fullWhere, orderBy, skip, take, include: TALENT_SUMMARY_INCLUDE }),
      this.prisma.talent.count({ where: fullWhere }),
    ]);
    return { items, total };
  }

  findByIds(ids: number[]) {
    return this.prisma.talent.findMany({ where: { AND: [PUBLIC_TALENT_WHERE, { id: { in: ids } }] }, include: TALENT_SUMMARY_INCLUDE });
  }

  /** 내 재능 (비활성 포함) */
  findByProvider(providerId: number) {
    return this.prisma.talent.findMany({
      where: { providerId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: TALENT_SUMMARY_INCLUDE,
    });
  }

  async findRegions() {
    const rows = await this.prisma.talent.findMany({
      where: { ...PUBLIC_TALENT_WHERE, location: { not: null } },
      distinct: ['location'],
      select: { location: true },
      orderBy: { location: 'asc' },
    });
    return rows.map((r) => r.location).filter((l): l is string => !!l);
  }

  /**
   * 회원이 참여 중인(제공자 또는 신청자) "시간을 점유하는" 예약 중 [from, to) 와 겹치는 것
   * — 한 사람은 같은 시간에 두 거래를 할 수 없다.
   */
  findBusyIntervals(memberIds: number[], from: Date, to: Date, db: Prisma.TransactionClient = this.prisma) {
    return db.booking.findMany({
      where: {
        status: { in: ACTIVE_BOOKING_STATUSES },
        startAt: { lt: to },
        endAt: { gt: from },
        OR: [{ providerId: { in: memberIds } }, { requesterId: { in: memberIds } }],
      },
      select: { id: true, startAt: true, endAt: true, providerId: true, requesterId: true },
    });
  }
}
