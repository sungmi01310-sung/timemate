import { Injectable } from '@nestjs/common';
import { ChallengeParticipantStatus, MemberStatus, type Prisma } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';

const AUTHOR = { select: { id: true, memberNickname: true, memberProfile: true } } as const;

export const CHALLENGE_INCLUDE = {
  creator: AUTHOR,
  _count: { select: { participants: { where: { status: ChallengeParticipantStatus.ACTIVE } } } },
} satisfies Prisma.ChallengeInclude;

export type ChallengeRow = Prisma.ChallengeGetPayload<{ include: typeof CHALLENGE_INCLUDE }>;

const PUBLIC_WHERE = { creator: { memberStatus: MemberStatus.ACTIVE } } satisfies Prisma.ChallengeWhereInput;

/**
 * 챌린지 Repository
 * 하루 1회 인증은 복합 UNIQUE(participantId, checkInDate) 가 DB 에서 보장한다. (동시 요청이 와도 1건만 저장)
 */
@Injectable()
export class ChallengeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(where: Prisma.ChallengeWhereInput, orderBy: Prisma.ChallengeOrderByWithRelationInput[], skip: number, take: number) {
    const fullWhere = { AND: [PUBLIC_WHERE, where] };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.challenge.findMany({ where: fullWhere, orderBy, skip, take, include: CHALLENGE_INCLUDE }),
      this.prisma.challenge.count({ where: fullWhere }),
    ]);
    return { items, total };
  }

  findById(id: number) {
    return this.prisma.challenge.findFirst({ where: { id, ...PUBLIC_WHERE }, include: CHALLENGE_INCLUDE });
  }

  create(creatorId: number, data: Omit<Prisma.ChallengeUncheckedCreateInput, 'creatorId'>) {
    return this.prisma.challenge.create({ data: { ...data, creatorId }, select: { id: true } });
  }

  findParticipant(challengeId: number, memberId: number) {
    return this.prisma.challengeParticipant.findUnique({ where: { challengeId_memberId: { challengeId, memberId } } });
  }

  /** 참여 (탈퇴했던 회원은 다시 ACTIVE — 이전 인증 기록은 유지) */
  join(challengeId: number, memberId: number) {
    return this.prisma.challengeParticipant.upsert({
      where: { challengeId_memberId: { challengeId, memberId } },
      create: { challengeId, memberId },
      update: { status: ChallengeParticipantStatus.ACTIVE },
    });
  }

  withdraw(id: number) {
    return this.prisma.challengeParticipant.update({ where: { id }, data: { status: ChallengeParticipantStatus.WITHDRAWN } });
  }

  countCheckIns(participantId: number) {
    return this.prisma.challengeCheckIn.count({ where: { participantId } });
  }

  hasCheckIn(participantId: number, date: Date) {
    return this.prisma.challengeCheckIn.findUnique({ where: { participantId_checkInDate: { participantId, checkInDate: date } }, select: { id: true } });
  }

  /** 인증 저장 — 같은 날 두 번째 요청은 UNIQUE 위반(P2002)으로 실패 */
  createCheckIn(participantId: number, checkInDate: Date, content: string, imageUrl: string | null) {
    return this.prisma.challengeCheckIn.create({
      data: { participantId, checkInDate, content, imageUrl },
      include: { participant: { select: { member: AUTHOR } } },
    });
  }

  /** 인증 피드 (공개: 닉네임·내용·이미지·날짜) */
  async findCheckIns(challengeId: number, skip: number, take: number) {
    const where = { participant: { challengeId, member: { memberStatus: MemberStatus.ACTIVE } } } satisfies Prisma.ChallengeCheckInWhereInput;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.challengeCheckIn.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        include: { participant: { select: { member: AUTHOR } } },
      }),
      this.prisma.challengeCheckIn.count({ where }),
    ]);
    return { items, total };
  }

  /** 내 인증 날짜 목록 (진행 달력용) */
  findMyCheckInDates(participantId: number) {
    return this.prisma.challengeCheckIn.findMany({ where: { participantId }, orderBy: { checkInDate: 'asc' }, select: { checkInDate: true } });
  }

  async findMine(memberId: number, skip: number, take: number, filter?: { state: 'ONGOING' | 'ENDED'; today: Date }) {
    const where: Prisma.ChallengeWhereInput = { participants: { some: { memberId, status: ChallengeParticipantStatus.ACTIVE } } };
    if (filter) where.endDate = filter.state === 'ENDED' ? { lt: filter.today } : { gte: filter.today };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.challenge.findMany({
        where,
        orderBy: [{ endDate: 'desc' }, { id: 'desc' }],
        skip,
        take,
        include: { ...CHALLENGE_INCLUDE, participants: { where: { memberId }, select: { id: true, _count: { select: { checkIns: true } } } } },
      }),
      this.prisma.challenge.count({ where }),
    ]);
    return { items, total };
  }

  takePendingImage(uploaderId: number, imageId: number) {
    return this.prisma.$transaction(async (tx) => {
      const img = await tx.postImage.findFirst({ where: { id: imageId, uploaderId, postId: null }, select: { id: true, path: true } });
      if (!img) return null;
      await tx.postImage.delete({ where: { id: img.id } });
      return img.path;
    });
  }
}
