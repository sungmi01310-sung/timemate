import { Injectable } from '@nestjs/common';
import { Prisma, type BookingStatus } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';
import { writeSystemMessage } from '../chat/chat-system.writer.js';

const MEMBER_BRIEF = { select: { id: true, memberNickname: true, memberProfile: true, memberStatus: true } } as const;

export const BOOKING_INCLUDE = {
  talent: { select: { id: true, category: true, imageUrl: true, status: true } },
  requester: MEMBER_BRIEF,
  provider: MEMBER_BRIEF,
  coinLock: { select: { amount: true, status: true, lockedAt: true, releasedAt: true, settledAt: true } },
  settlement: { select: { amount: true, settledAt: true } },
  dispute: { select: { reason: true, description: true, status: true, reportedById: true, createdAt: true } },
} satisfies Prisma.BookingInclude;

export const BOOKING_DETAIL_INCLUDE = {
  ...BOOKING_INCLUDE,
  histories: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { changedBy: MEMBER_BRIEF } },
} satisfies Prisma.BookingInclude;

export type BookingWithRelations = Prisma.BookingGetPayload<{ include: typeof BOOKING_INCLUDE }>;
export type BookingWithDetail = Prisma.BookingGetPayload<{ include: typeof BOOKING_DETAIL_INCLUDE }>;

/**
 * 예약 Repository — Prisma 쿼리만 담당
 * 트랜잭션 안에서 쓰는 메서드는 tx(TransactionClient)를 받는다.
 */
@Injectable()
export class BookingRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * READ COMMITTED 트랜잭션 — 잠금 대기 후 다시 조회할 때 "방금 커밋된" 예약이 보이도록
   * (REPEATABLE READ 는 트랜잭션 시작 시점 스냅샷을 볼 수 있어 겹침 검사에 부적합)
   */
  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10_000 });
  }

  /**
   * 회원 행을 id 오름차순으로 잠근다 (SELECT … FOR UPDATE)
   * → 같은 회원이 관련된 신청은 한 번에 하나씩 처리된다. 순서를 고정해 교착 상태를 막는다.
   */
  async lockMembers(tx: Prisma.TransactionClient, memberIds: number[]) {
    const ids = [...new Set(memberIds)].sort((a, b) => a - b);
    await tx.$queryRaw`SELECT id FROM tbl_member WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
  }

  /** 예약 + 첫 이력 + 채팅방(참여자 2명) + 첫 시스템 메시지를 한 트랜잭션에서 만든다 (STEP 7) */
  async create(tx: Prisma.TransactionClient, data: Prisma.BookingUncheckedCreateInput, changedById: number) {
    const booking = await tx.booking.create({
      data: { ...data, histories: { create: { previousStatus: null, newStatus: data.status ?? 'PENDING', changedById } } },
      include: BOOKING_DETAIL_INCLUDE,
    });
    const first = booking.histories[0];
    await writeSystemMessage(tx, {
      bookingId: booking.id,
      historyId: first.id,
      from: null,
      to: first.newStatus,
      reason: null,
      actorId: changedById,
      createdAt: first.createdAt,
    });
    return booking;
  }

  /**
   * 예약 행 잠금 (SELECT … FOR UPDATE) 후 최신 값 조회
   * 같은 예약에 대한 확정·완료·취소·신고는 이 잠금 때문에 한 번에 하나씩 처리된다.
   * 잠금 순서: 예약 행 → 지갑 행(memberId 오름차순) — 모든 거래 API 가 같은 순서를 지켜 교착 상태를 막는다.
   */
  async lockBooking(tx: Prisma.TransactionClient, id: number) {
    await tx.$queryRaw`SELECT id FROM tbl_booking WHERE id = ${id} FOR UPDATE`;
    return tx.booking.findUnique({ where: { id } });
  }

  /** 트랜잭션 안에서 상태 이력 기록 */
  /** 트랜잭션 안에서 상태 이력 + 채팅 시스템 메시지 기록 (둘은 함께 커밋·롤백된다) */
  async addHistory(tx: Prisma.TransactionClient, bookingId: number, from: BookingStatus, to: BookingStatus, changedById: number, reason: string | null) {
    const history = await tx.bookingStatusHistory.create({ data: { bookingId, previousStatus: from, newStatus: to, changedById, reason } });
    await writeSystemMessage(tx, { bookingId, historyId: history.id, from, to, reason, actorId: changedById, createdAt: history.createdAt });
    return history;
  }

  findParties(id: number) {
    return this.prisma.booking.findUnique({
      where: { id },
      select: { id: true, requesterId: true, providerId: true, status: true, startAt: true },
    });
  }

  findDetail(id: number) {
    return this.prisma.booking.findUnique({ where: { id }, include: BOOKING_DETAIL_INCLUDE });
  }

  /**
   * 조건부 상태 변경 — "현재 상태가 from 일 때만" 바꾼다.
   * 동시에 수락·취소가 들어오면 한 쪽만 count=1, 나머지는 0 (→ 409)
   */
  async changeStatus(
    id: number,
    from: BookingStatus,
    to: BookingStatus,
    changedById: number,
    reason: string | null,
    extra: Prisma.BookingUncheckedUpdateManyInput = {},
    /** 같은 트랜잭션에서 추가로 할 일 (STEP 15: Outbox 이벤트 기록) */
    onChanged?: (tx: Prisma.TransactionClient, historyId: number) => Promise<void>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.booking.updateMany({ where: { id, status: from }, data: { ...extra, status: to } });
      if (count === 0) return false;
      const h = await this.addHistory(tx, id, from, to, changedById, reason);
      await onChanged?.(tx, h.id);
      return true;
    });
  }

  async list(where: Prisma.BookingWhereInput, skip: number, take: number) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take, include: BOOKING_INCLUDE }),
      this.prisma.booking.count({ where }),
    ]);
    return { items, total };
  }
}
