import { Injectable } from '@nestjs/common';
import { MemberStatus, StudyMemberRole, StudyMemberStatus, type Prisma, type StudyGroupStatus } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';

const AUTHOR = { select: { id: true, memberNickname: true, memberProfile: true } } as const;

export const GROUP_SUMMARY_INCLUDE = {
  owner: AUTHOR,
  _count: { select: { members: { where: { status: StudyMemberStatus.APPROVED } } } },
} satisfies Prisma.StudyGroupInclude;

export const GROUP_DETAIL_INCLUDE = {
  ...GROUP_SUMMARY_INCLUDE,
  members: {
    where: { status: { in: [StudyMemberStatus.APPROVED, StudyMemberStatus.PENDING] } },
    orderBy: [{ role: 'asc' }, { approvedAt: 'asc' }, { id: 'asc' }],
    include: { member: AUTHOR },
  },
} satisfies Prisma.StudyGroupInclude;

export type GroupWithSummary = Prisma.StudyGroupGetPayload<{ include: typeof GROUP_SUMMARY_INCLUDE }>;
export type GroupWithDetail = Prisma.StudyGroupGetPayload<{ include: typeof GROUP_DETAIL_INCLUDE }>;
type Tx = Prisma.TransactionClient;

/** 공개 목록 = 활동 중인 회원이 만든 모임 */
const PUBLIC_GROUP_WHERE = { owner: { memberStatus: MemberStatus.ACTIVE } } satisfies Prisma.StudyGroupWhereInput;

/**
 * 스터디·모임 Repository
 * 정원 제어: 참여·승인은 트랜잭션 안에서 모임 행을 SELECT … FOR UPDATE 로 잠근 뒤 APPROVED 인원을 다시 센다.
 * → 같은 모임에 동시에 신청이 몰려도 한 번에 한 요청만 인원을 세고 저장하므로 정원을 넘지 않는다.
 */
@Injectable()
export class GroupRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>) {
    return this.prisma.$transaction(fn);
  }

  async findPage(where: Prisma.StudyGroupWhereInput, orderBy: Prisma.StudyGroupOrderByWithRelationInput[], skip: number, take: number) {
    const fullWhere = { AND: [PUBLIC_GROUP_WHERE, where] };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.studyGroup.findMany({ where: fullWhere, orderBy, skip, take, include: GROUP_SUMMARY_INCLUDE }),
      this.prisma.studyGroup.count({ where: fullWhere }),
    ]);
    return { items, total };
  }

  findDetail(id: number) {
    return this.prisma.studyGroup.findFirst({ where: { id, ...PUBLIC_GROUP_WHERE }, include: GROUP_DETAIL_INCLUDE });
  }

  findMembership(groupId: number, memberId: number, db: Tx | PrismaService = this.prisma) {
    return db.studyGroupMember.findUnique({ where: { groupId_memberId: { groupId, memberId } } });
  }

  /** 모임 생성 + 모임장(OWNER, APPROVED) 등록을 한 트랜잭션으로 */
  create(ownerId: number, data: Omit<Prisma.StudyGroupUncheckedCreateInput, 'ownerId'>) {
    return this.prisma.$transaction(async (tx) => {
      const group = await tx.studyGroup.create({ data: { ...data, ownerId } });
      await tx.studyGroupMember.create({
        data: { groupId: group.id, memberId: ownerId, role: StudyMemberRole.OWNER, status: StudyMemberStatus.APPROVED, approvedAt: new Date() },
      });
      return group;
    });
  }

  update(id: number, data: Prisma.StudyGroupUpdateInput) {
    return this.prisma.studyGroup.update({ where: { id }, data });
  }

  /** 행 잠금 — 트랜잭션이 끝날 때까지 같은 모임의 다른 참여·승인 요청은 대기 */
  async lockGroup(tx: Tx, id: number) {
    await tx.$queryRaw`SELECT id FROM tbl_study_group WHERE id = ${id} FOR UPDATE`;
    return tx.studyGroup.findUnique({ where: { id } });
  }

  countApproved(tx: Tx, groupId: number) {
    return tx.studyGroupMember.count({ where: { groupId, status: StudyMemberStatus.APPROVED } });
  }

  upsertMembership(tx: Tx, groupId: number, memberId: number, status: StudyMemberStatus, message: string | null) {
    const approvedAt = status === StudyMemberStatus.APPROVED ? new Date() : null;
    return tx.studyGroupMember.upsert({
      where: { groupId_memberId: { groupId, memberId } },
      create: { groupId, memberId, status, message, approvedAt },
      update: { status, message, approvedAt, joinedAt: new Date() },
    });
  }

  setMemberStatus(id: number, status: StudyMemberStatus, db: Tx | PrismaService = this.prisma) {
    return db.studyGroupMember.update({
      where: { id },
      data: { status, ...(status === StudyMemberStatus.APPROVED && { approvedAt: new Date() }) },
    });
  }

  setGroupStatus(tx: Tx, id: number, status: StudyGroupStatus) {
    return tx.studyGroup.update({ where: { id }, data: { status } });
  }

  /** 모집이 끝나면 대기 중인 신청은 모두 거절 처리 */
  /** 승인·대기 중인 회원 id (모임장 포함) */
  async findActiveMemberIds(tx: Tx, groupId: number) {
    const rows = await tx.studyGroupMember.findMany({
      where: { groupId, status: { in: [StudyMemberStatus.APPROVED, StudyMemberStatus.PENDING] } },
      select: { memberId: true },
    });
    return rows.map((r) => r.memberId);
  }

  rejectPending(tx: Tx, groupId: number) {
    return tx.studyGroupMember.updateMany({ where: { groupId, status: StudyMemberStatus.PENDING }, data: { status: StudyMemberStatus.REJECTED } });
  }

  /** 내 모임 (모임장 + 참여 중 + 신청 중) */
  async findMine(memberId: number, skip: number, take: number, role?: 'OWNER' | 'MEMBER') {
    const mine: Prisma.StudyGroupMemberWhereInput = { memberId, status: { in: [StudyMemberStatus.APPROVED, StudyMemberStatus.PENDING] } };
    if (role) mine.role = role === 'OWNER' ? StudyMemberRole.OWNER : StudyMemberRole.MEMBER;
    const where = { members: { some: mine } } satisfies Prisma.StudyGroupWhereInput;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.studyGroup.findMany({
        where,
        orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
        skip,
        take,
        include: { ...GROUP_SUMMARY_INCLUDE, members: { where: { memberId }, select: { status: true, role: true } } },
      }),
      this.prisma.studyGroup.count({ where }),
    ]);
    return { items, total };
  }

  /** 모임 대표 이미지로 쓸 업로드 이미지(본인 · 미사용) — 사용하면 게시글 이미지 대기열에서 뺀다 */
  async takePendingImage(uploaderId: number, imageId: number) {
    const img = await this.prisma.postImage.findFirst({ where: { id: imageId, uploaderId, postId: null }, select: { id: true, path: true } });
    if (!img) return null;
    await this.prisma.postImage.delete({ where: { id: img.id } });
    return img.path;
  }
}
