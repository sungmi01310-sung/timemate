import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingStatus, MeetingType, MemberStatus, TalentStatus, type Prisma } from '@prisma/client';
import { BookingRepository, type BookingWithDetail, type BookingWithRelations } from '../../repository/booking/booking.repository.js';
import { OutboxService } from '../payment/outbox.service.js';
import { TalentRepository } from '../../repository/talent/talent.repository.js';
import { TalentImageStorage } from '../talent/talent-image.storage.js';
import type { BookingListQuery, CreateBookingDTO } from '../../domain/dto/booking.dto.js';
import type { BookingDetailResponse, BookingPageResponse, BookingResponse } from '../../domain/response/booking.response.js';
import { BOOKING_WINDOW_DAYS, coinOf } from '../../config/booking.constants.js';
import { addDays, dbDateToKey, toKstIso, toKstParts, todayKst } from '../../common/util/kst-time.util.js';
import { fitsWeeklyRule } from '../../common/util/slot.util.js';
import { displayNickname } from '../../common/util/display-name.util.js';

type BookingAction = 'accept' | 'reject';

export const STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING: '수락 대기',
  ACCEPTED: '수락됨',
  REJECTED: '거절됨',
  CANCELLED: '취소됨',
  CONFIRMED: '예약 확정',
  IN_PROGRESS: '진행 중',
  COMPLETED: '완료',
  DISPUTED: '분쟁 중',
};

export const RACE_MESSAGE = '다른 요청으로 상태가 먼저 바뀌었어요. 새로고침 후 다시 확인해 주세요.';

const iso = (d: Date | null) => (d ? toKstIso(d) : null);

/**
 * 예약(신청) 서비스 — 신청·수락·거절·조회
 *
 * - 신청자·제공자 ID 는 항상 JWT 와 DB(재능의 providerId)에서 결정한다. 클라이언트 값은 쓰지 않는다.
 * - 코인은 신청 시점에 서버가 계산해 "스냅샷"으로 저장한다. 잠금·정산·반환은 TradeService(STEP 8).
 * - 상태 변경은 서버 규칙으로만: PENDING → ACCEPTED / REJECTED (취소·확정·완료·신고는 TradeService)
 */
@Injectable()
export class BookingService {
  constructor(
    private readonly bookingRepository: BookingRepository,
    private readonly talentRepository: TalentRepository,
    private readonly imageStorage: TalentImageStorage,
    private readonly outbox: OutboxService,
  ) {}

  // ───────────────────────── 권한 규칙 ─────────────────────────

  /** 이 회원이 지금 할 수 있는 동작 (화면 버튼 노출 + 서버 검증에 같은 규칙 사용) */
  static actionsFor(
    b: {
      requesterId: number;
      providerId: number;
      status: BookingStatus;
      startAt: Date;
      requesterCompletedAt?: Date | null;
      providerCompletedAt?: Date | null;
    },
    memberId: number,
    now = new Date(),
  ) {
    const notStarted = b.startAt.getTime() > now.getTime();
    const isProvider = b.providerId === memberId;
    const isRequester = b.requesterId === memberId;
    const isParty = isProvider || isRequester;
    const confirmed = b.status === BookingStatus.CONFIRMED;
    const myCompleted = isRequester ? b.requesterCompletedAt : b.providerCompletedAt;
    return {
      canAccept: isProvider && b.status === BookingStatus.PENDING && notStarted,
      canReject: isProvider && b.status === BookingStatus.PENDING,
      canConfirm: isRequester && b.status === BookingStatus.ACCEPTED && notStarted,
      canCancel:
        notStarted && ((isRequester && (b.status === BookingStatus.PENDING || b.status === BookingStatus.ACCEPTED)) || (isParty && confirmed)),
      canComplete: isParty && confirmed && !notStarted && !myCompleted,
      canDispute: isParty && confirmed && !notStarted && !myCompleted,
    };
  }

  // ───────────────────────── 변환 ─────────────────────────

  private member(m: { id: number; memberNickname: string; memberProfile: string | null; memberStatus?: MemberStatus }) {
    return { id: m.id, nickname: displayNickname(m), profileImageUrl: m.memberStatus === MemberStatus.WITHDRAWN ? null : m.memberProfile };
  }

  toResponse(b: BookingWithRelations, memberId: number): BookingResponse {
    return {
      id: b.id,
      status: b.status,
      role: b.providerId === memberId ? 'PROVIDER' : 'REQUESTER',
      talent: {
        id: b.talent.id,
        title: b.talentTitle,
        category: b.talent.category,
        imageUrl: this.imageStorage.toPublicUrl(b.talent.imageUrl),
        status: b.talent.status,
      },
      requester: this.member(b.requester),
      provider: this.member(b.provider),
      startAt: toKstIso(b.startAt),
      endAt: toKstIso(b.endAt),
      durationMinutes: b.durationMinutes,
      requiredTimeCoin: b.requiredTimeCoin,
      meetingType: b.meetingType,
      location: b.location,
      message: b.message,
      rejectReason: b.rejectReason,
      confirmedAt: iso(b.confirmedAt),
      requesterCompletedAt: iso(b.requesterCompletedAt),
      providerCompletedAt: iso(b.providerCompletedAt),
      completedAt: iso(b.completedAt),
      cancelledAt: iso(b.cancelledAt),
      coinLock: b.coinLock
        ? {
            amount: b.coinLock.amount,
            status: b.coinLock.status,
            lockedAt: toKstIso(b.coinLock.lockedAt),
            releasedAt: iso(b.coinLock.releasedAt),
            settledAt: iso(b.coinLock.settledAt),
          }
        : null,
      settlement: b.settlement ? { amount: b.settlement.amount, settledAt: toKstIso(b.settlement.settledAt) } : null,
      dispute: b.dispute
        ? {
            reason: b.dispute.reason,
            description: b.dispute.description,
            status: b.dispute.status,
            reportedByMe: b.dispute.reportedById === memberId,
            createdAt: toKstIso(b.dispute.createdAt),
          }
        : null,
      actions: BookingService.actionsFor(b, memberId),
      createdAt: toKstIso(b.createdAt),
      updatedAt: toKstIso(b.updatedAt),
    };
  }

  toDetail(b: BookingWithDetail, memberId: number): BookingDetailResponse {
    return Object.assign(this.toResponse(b, memberId), {
      histories: b.histories.map((h) => ({
        previousStatus: h.previousStatus,
        newStatus: h.newStatus,
        changedBy: this.member(h.changedBy),
        reason: h.reason,
        createdAt: toKstIso(h.createdAt),
      })),
    });
  }

  // ───────────────────────── 신청 ─────────────────────────

  async create(requesterId: number, dto: CreateBookingDTO, now = new Date()) {
    const talent = await this.talentRepository.findDetailById(dto.talentId);
    if (!talent || talent.status !== TalentStatus.ACTIVE) throw new NotFoundException('재능을 찾을 수 없어요.');
    if (talent.providerId === requesterId) throw new BadRequestException('본인이 등록한 재능은 신청할 수 없어요.');

    // ── 시간 검증 (모두 서버 기준) ──
    const startAt = new Date(dto.startAt);
    if (Number.isNaN(startAt.getTime()) || startAt.getTime() % 60_000 !== 0) {
      throw new BadRequestException('시작 시각 형식이 올바르지 않습니다.');
    }
    if (startAt.getTime() <= now.getTime()) throw new BadRequestException('이미 지난 시간은 신청할 수 없어요.');

    const { dateKey, minute, dayOfWeek } = toKstParts(startAt);
    if (dateKey > addDays(todayKst(now), BOOKING_WINDOW_DAYS)) {
      throw new BadRequestException(`오늘부터 ${BOOKING_WINDOW_DAYS}일 이내의 일정만 신청할 수 있어요.`);
    }
    if (talent.blockedDates.some((b) => dbDateToKey(b.date) === dateKey)) {
      throw new BadRequestException('제공자가 예약을 받지 않는 날짜예요.');
    }
    const duration = talent.durationMinutes;
    if (!fitsWeeklyRule(talent.availability, dayOfWeek, minute, duration)) {
      throw new BadRequestException('제공자의 예약 가능 시간이 아니에요. 일정을 다시 선택해 주세요.');
    }
    const endAt = new Date(startAt.getTime() + duration * 60_000);

    // ── 진행 방식: 재능이 온·오프라인 모두 가능할 때만 신청자가 고른다 ──
    let meetingType: MeetingType = talent.meetingType;
    if (talent.meetingType === MeetingType.BOTH) {
      meetingType = dto.meetingType === 'OFFLINE' ? MeetingType.OFFLINE : MeetingType.ONLINE;
    } else if (dto.meetingType && dto.meetingType !== talent.meetingType) {
      throw new BadRequestException('이 재능에서 지원하지 않는 진행 방식이에요.');
    }

    const providerId = talent.providerId;
    const created = await this.bookingRepository.transaction(async (tx) => {
      // 1) 제공자·신청자 행 잠금 → 같은 사람이 얽힌 신청은 순서대로 처리
      await this.bookingRepository.lockMembers(tx, [providerId, requesterId]);

      // 2) 잠금 후 최신 상태로 다시 확인
      const fresh = await tx.talent.findUnique({ where: { id: talent.id }, select: { status: true, provider: { select: { memberStatus: true } } } });
      if (fresh?.status !== TalentStatus.ACTIVE || fresh.provider.memberStatus !== MemberStatus.ACTIVE) {
        throw new NotFoundException('재능을 찾을 수 없어요.');
      }

      // 3) 시간 겹침 검사 (제공자·신청자 모두)
      const busy = await this.talentRepository.findBusyIntervals([providerId, requesterId], startAt, endAt, tx);
      if (busy.some((b) => b.requesterId === requesterId || b.providerId === requesterId)) {
        throw new ConflictException('같은 시간에 이미 진행 예정인 다른 신청·예약이 있어요.');
      }
      if (busy.length > 0) throw new ConflictException('방금 다른 신청이 접수되어 이 시간은 마감되었어요. 다른 시간을 선택해 주세요.');

      // 4) 저장 (조건 스냅샷 + 상태 이력)
      const data: Prisma.BookingUncheckedCreateInput = {
        talentId: talent.id,
        requesterId,
        providerId,
        startAt,
        endAt,
        status: BookingStatus.PENDING,
        message: dto.message,
        talentTitle: talent.title,
        durationMinutes: duration,
        requiredTimeCoin: coinOf(duration),
        meetingType,
        location: meetingType === MeetingType.ONLINE ? null : talent.location,
      };
      const booking = await this.bookingRepository.create(tx, data, requesterId);
      // 같은 트랜잭션에 이벤트 기록 → 커밋 후 Outbox 워커가 발행 (STEP 15)
      await this.outbox.add(tx, {
        eventType: 'booking.requested',
        bookingId: booking.id,
        version: booking.histories[0].id,
        memberIds: [requesterId, providerId],
        actorId: requesterId,
        status: BookingStatus.PENDING,
      });
      return booking;
    });
    this.outbox.kick();
    return this.toDetail(created, requesterId);
  }

  // ───────────────────────── 상태 변경 ─────────────────────────

  async accept(id: number, memberId: number) {
    return this.transition(id, memberId, 'accept');
  }

  async reject(id: number, memberId: number, reason?: string) {
    return this.transition(id, memberId, 'reject', reason);
  }

  /** 수락·거절 (취소는 코인 반환이 얽히므로 TradeService.cancel) */
  private async transition(id: number, memberId: number, action: BookingAction, reason?: string, now = new Date()) {
    const booking = await this.bookingRepository.findParties(id);
    // 당사자가 아니면 존재 여부도 알려주지 않는다
    if (!booking || (booking.requesterId !== memberId && booking.providerId !== memberId)) {
      throw new NotFoundException('신청 내역을 찾을 수 없어요.');
    }
    if (booking.providerId !== memberId) throw new ForbiddenException('신청을 받은 제공자만 처리할 수 있어요.');

    if (booking.status !== BookingStatus.PENDING) {
      throw new ConflictException(`이미 처리된 신청이에요. (현재 상태: ${STATUS_LABEL[booking.status]})`);
    }
    if (action === 'accept' && booking.startAt.getTime() <= now.getTime()) {
      throw new ConflictException('시작 시간이 지난 신청은 수락할 수 없어요.');
    }

    const to = action === 'accept' ? BookingStatus.ACCEPTED : BookingStatus.REJECTED;
    const trimmed = reason?.trim() || null;
    const changed = await this.bookingRepository.changeStatus(
      id,
      booking.status,
      to,
      memberId,
      trimmed,
      action === 'reject' ? { rejectReason: trimmed } : {},
      (tx, historyId) =>
        this.outbox
          .add(tx, {
            eventType: action === 'accept' ? 'booking.accepted' : 'booking.rejected',
            bookingId: id,
            version: historyId,
            memberIds: [booking.requesterId, booking.providerId],
            actorId: memberId,
            status: to,
          })
          .then(() => undefined),
    );
    if (!changed) throw new ConflictException(RACE_MESSAGE);
    this.outbox.kick();
    return this.detail(id, memberId);
  }

  // ───────────────────────── 조회 ─────────────────────────

  async detail(id: number, memberId: number) {
    const booking = await this.bookingRepository.findDetail(id);
    if (!booking || (booking.requesterId !== memberId && booking.providerId !== memberId)) {
      throw new NotFoundException('신청 내역을 찾을 수 없어요.');
    }
    return this.toDetail(booking, memberId);
  }

  /** role=ALL: 받은 + 보낸 전체 (마이페이지 거래 관리, STEP 10) — 대상은 항상 JWT 회원 본인 */
  async list(memberId: number, role: 'REQUESTER' | 'PROVIDER' | 'ALL', query: BookingListQuery): Promise<BookingPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const groups: Record<'ACTIVE' | 'CANCELLED', BookingStatus[]> = {
      ACTIVE: [BookingStatus.PENDING, BookingStatus.ACCEPTED, BookingStatus.IN_PROGRESS, BookingStatus.DISPUTED],
      CANCELLED: [BookingStatus.CANCELLED, BookingStatus.REJECTED],
    };
    const where: Prisma.BookingWhereInput = {
      ...(role === 'REQUESTER' ? { requesterId: memberId } : role === 'PROVIDER' ? { providerId: memberId } : { OR: [{ requesterId: memberId }, { providerId: memberId }] }),
      ...(query.status ? { status: query.status } : query.statusGroup ? { status: { in: groups[query.statusGroup] } } : {}),
    };
    const { items, total } = await this.bookingRepository.list(where, (page - 1) * pageSize, pageSize);
    return {
      items: items.map((b) => this.toResponse(b, memberId)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }
}
