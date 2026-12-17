import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingStatus, DisputeReason, Prisma, type Booking } from '@prisma/client';
import { BookingRepository } from '../../repository/booking/booking.repository.js';
import { WalletService } from '../wallet/wallet.service.js';
import { BookingService, RACE_MESSAGE, STATUS_LABEL } from './booking.service.js';
import { TradeEvents, type TradeEventName } from './trade.events.js';

type Tx = Prisma.TransactionClient;

export const DISPUTE_REASON_LABEL: Record<DisputeReason, string> = {
  NO_SHOW: '상대방이 나타나지 않았어요',
  NOT_AS_DESCRIBED: '안내된 내용과 달랐어요',
  INCOMPLETE: '약속한 시간·내용을 다 채우지 못했어요',
  MISCONDUCT: '부적절한 언행이 있었어요',
  OTHER: '기타',
};

/** MySQL 교착 상태(1213)·쓰기 충돌 → Prisma P2034 */
function isRetryable(e: unknown) {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034') return true;
  return e instanceof Error && /deadlock|1213/i.test(e.message);
}

/**
 * 거래 서비스 — 확정(LOCK)·완료 확인(정산)·취소(반환)·문제 신고
 *
 * 모든 메서드는 "하나의 트랜잭션"에서 처리한다.
 *   예약 행 잠금 → 상태 검증 → 지갑 행 잠금 → 코인 이동 + 원장 기록 → 예약 상태 조건부 변경 → 이력 기록 → 커밋
 * 중간에 어떤 오류가 나도 전부 롤백된다. 이벤트는 커밋이 끝난 뒤에만 발행한다.
 * 회원 ID 는 JWT 에서만, 코인 금액은 DB 에 저장된 예약 스냅샷(requiredTimeCoin)에서만 가져온다.
 */
@Injectable()
export class TradeService {
  constructor(
    private readonly bookingRepository: BookingRepository,
    private readonly walletService: WalletService,
    private readonly bookingService: BookingService,
    private readonly events: TradeEvents,
  ) {}

  /** 트랜잭션 실행 — 교착 상태로 실패하면 1번만 다시 시도 (MySQL 이 한 쪽을 롤백시킨 경우) */
  private async run<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      try {
        return await this.bookingRepository.transaction(fn);
      } catch (e) {
        if (!isRetryable(e)) throw e;
        return await this.bookingRepository.transaction(fn);
      }
    } catch (e) {
      // UNIQUE 충돌(원장 idempotencyKey, CoinLock·Settlement·Dispute 의 bookingId) = 이미 처리된 작업 → 전체 롤백 후 409
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('이미 처리된 거래 요청이에요. 새로고침 후 다시 확인해 주세요.');
      }
      throw e;
    }
  }

  /** 예약 행을 잠그고 당사자인지 확인 (당사자가 아니면 존재 여부도 알려주지 않음) */
  private async lockAsParty(tx: Tx, id: number, memberId: number) {
    const b = await this.bookingRepository.lockBooking(tx, id);
    if (!b || (b.requesterId !== memberId && b.providerId !== memberId)) throw new NotFoundException('신청 내역을 찾을 수 없어요.');
    return b;
  }

  private publish(events: TradeEventName[], b: Pick<Booking, 'id' | 'requesterId' | 'providerId'>, actorId: number, walletMembers: number[] = []) {
    for (const name of events) this.events.emit(name, { bookingId: b.id, memberIds: [b.requesterId, b.providerId], actorId });
    for (const memberId of walletMembers) this.events.emit('wallet.updated', { bookingId: b.id, memberIds: [memberId], actorId });
  }

  // ───────────────────────── 거래 확정 (코인 LOCK) ─────────────────────────

  async confirm(id: number, memberId: number, now = new Date()) {
    const b = await this.run(async (tx) => {
      const b = await this.lockAsParty(tx, id, memberId);
      if (b.providerId === memberId) throw new ForbiddenException('신청한 회원만 거래를 확정할 수 있어요.');
      if (b.status !== BookingStatus.ACCEPTED) {
        throw new ConflictException(`확정할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
      }
      if (b.startAt.getTime() <= now.getTime()) throw new ConflictException('시작 시간이 지난 신청은 확정할 수 없어요.');

      // 지갑 행 잠금 → 잔액 조건부 차감(사용 가능 → 잠금) + CoinLock + 원장
      await this.walletService.lockWallets(tx, [b.requesterId]);
      await this.walletService.lockForBooking(tx, { bookingId: b.id, memberId: b.requesterId, amount: b.requiredTimeCoin, title: b.talentTitle });

      const { count } = await tx.booking.updateMany({
        where: { id, status: BookingStatus.ACCEPTED },
        data: { status: BookingStatus.CONFIRMED, confirmedAt: now },
      });
      if (count === 0) throw new ConflictException(RACE_MESSAGE);
      await this.bookingRepository.addHistory(tx, id, BookingStatus.ACCEPTED, BookingStatus.CONFIRMED, memberId, `${b.requiredTimeCoin} TC 잠금`);
      return b;
    });
    this.publish(['trade.confirmed'], b, memberId, [b.requesterId]);
    return this.bookingService.detail(id, memberId);
  }

  // ───────────────────────── 완료 확인 → 양측 확인 시 정산 ─────────────────────────

  async complete(id: number, memberId: number, now = new Date()) {
    const result = await this.run(async (tx) => {
      const b = await this.lockAsParty(tx, id, memberId);
      // 이미 정산된 거래에 다시 요청 → 아무것도 바꾸지 않고 현재 상태 반환 (멱등)
      if (b.status === BookingStatus.COMPLETED) return { b, changed: false, settled: false };
      if (b.status === BookingStatus.DISPUTED) {
        throw new ConflictException('문제 신고가 접수된 거래는 정산이 보류돼요. 운영자 확인 후 처리됩니다.');
      }
      if (b.status !== BookingStatus.CONFIRMED) {
        throw new ConflictException(`완료 확인을 할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
      }
      if (b.startAt.getTime() > now.getTime()) throw new ConflictException('예약 시작 시각 이후에 완료 확인을 할 수 있어요.');

      const isRequester = b.requesterId === memberId;
      const mine = isRequester ? b.requesterCompletedAt : b.providerCompletedAt;
      if (mine) return { b, changed: false, settled: false }; // 본인은 이미 확인함 (멱등)

      // "내 확인 시각이 아직 비어 있을 때만" 기록 → 같은 사람이 동시에 두 번 눌러도 1번만 반영
      const markArgs: Prisma.BookingUpdateManyArgs = isRequester
        ? { where: { id, status: BookingStatus.CONFIRMED, requesterCompletedAt: null }, data: { requesterCompletedAt: now } }
        : { where: { id, status: BookingStatus.CONFIRMED, providerCompletedAt: null }, data: { providerCompletedAt: now } };
      const marked = await tx.booking.updateMany(markArgs);
      if (marked.count === 0) throw new ConflictException(RACE_MESSAGE);
      await this.bookingRepository.addHistory(
        tx,
        id,
        BookingStatus.CONFIRMED,
        BookingStatus.CONFIRMED,
        memberId,
        isRequester ? '신청자 완료 확인' : '제공자 완료 확인',
      );

      const other = isRequester ? b.providerCompletedAt : b.requesterCompletedAt;
      if (!other) return { b, changed: true, settled: false }; // 한쪽만 확인 → 정산 대기 (COMPLETED 로 바꾸지 않음)

      // 양측 모두 확인 → 같은 트랜잭션에서 정산
      await this.walletService.lockWallets(tx, [b.requesterId, b.providerId]);
      const amount = await this.walletService.settleBooking(tx, {
        bookingId: b.id,
        requesterId: b.requesterId,
        providerId: b.providerId,
        title: b.talentTitle,
      });
      const done = await tx.booking.updateMany({
        where: { id, status: BookingStatus.CONFIRMED },
        data: { status: BookingStatus.COMPLETED, completedAt: now },
      });
      if (done.count === 0) throw new ConflictException(RACE_MESSAGE);
      await this.bookingRepository.addHistory(tx, id, BookingStatus.CONFIRMED, BookingStatus.COMPLETED, memberId, `양측 완료 확인 · ${amount} TC 정산`);
      return { b, changed: true, settled: true };
    });

    if (result.settled) this.publish(['trade.completed'], result.b, memberId, [result.b.requesterId, result.b.providerId]);
    else if (result.changed) this.publish(['trade.completionRequested'], result.b, memberId);
    return { settled: result.settled, booking: await this.bookingService.detail(id, memberId) };
  }

  // ───────────────────────── 취소 (확정 후면 코인 반환) ─────────────────────────

  async cancel(id: number, memberId: number, reason?: string, now = new Date()) {
    const result = await this.run(async (tx) => {
      const b = await this.lockAsParty(tx, id, memberId);
      const isProvider = b.providerId === memberId;

      if (b.status === BookingStatus.PENDING || b.status === BookingStatus.ACCEPTED) {
        if (isProvider) throw new ForbiddenException('확정 전 신청은 신청한 회원만 취소할 수 있어요. 제공자는 수락 전 거절을 이용해 주세요.');
      } else if (b.status !== BookingStatus.CONFIRMED) {
        throw new ConflictException(`취소할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
      }
      if (b.startAt.getTime() <= now.getTime()) {
        throw new ConflictException('이미 시작 시간이 지나 취소할 수 없어요. 문제가 있었다면 문제 신고를 이용해 주세요.');
      }

      // 확정된 거래 → 잠긴 코인 전액 반환 (위약금 없음)
      let refunded: number | null = null;
      if (b.status === BookingStatus.CONFIRMED) {
        await this.walletService.lockWallets(tx, [b.requesterId]);
        refunded = await this.walletService.refundBooking(tx, b.id, b.talentTitle);
      }

      const { count } = await tx.booking.updateMany({
        where: { id, status: b.status },
        data: { status: BookingStatus.CANCELLED, cancelledAt: now },
      });
      if (count === 0) throw new ConflictException(RACE_MESSAGE);
      const trimmed = reason?.trim() || null;
      const note = refunded ? `${trimmed ? `${trimmed} · ` : ''}${refunded} TC 반환` : trimmed;
      await this.bookingRepository.addHistory(tx, id, b.status, BookingStatus.CANCELLED, memberId, note);
      return { b, refunded };
    });

    this.publish(['trade.cancelled'], result.b, memberId, result.refunded ? [result.b.requesterId] : []);
    return { refunded: result.refunded, booking: await this.bookingService.detail(id, memberId) };
  }

  // ───────────────────────── 문제 신고 (정산 보류) ─────────────────────────

  async dispute(id: number, memberId: number, reason: DisputeReason, description: string, now = new Date()) {
    const b = await this.run(async (tx) => {
      const b = await this.lockAsParty(tx, id, memberId);
      if (b.status !== BookingStatus.CONFIRMED) {
        throw new ConflictException(`문제 신고를 할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
      }
      if (b.startAt.getTime() > now.getTime()) {
        throw new ConflictException('시작 전에는 문제 신고 대신 거래를 취소할 수 있어요.');
      }
      const mine = b.requesterId === memberId ? b.requesterCompletedAt : b.providerCompletedAt;
      if (mine) throw new ConflictException('이미 완료 확인을 한 거래예요.');

      const { count } = await tx.booking.updateMany({ where: { id, status: BookingStatus.CONFIRMED }, data: { status: BookingStatus.DISPUTED } });
      if (count === 0) throw new ConflictException(RACE_MESSAGE);
      // bookingId UNIQUE → 거래당 신고 1건. 코인은 LOCKED 상태 그대로 보류된다.
      await tx.tradeDispute.create({ data: { bookingId: id, reportedById: memberId, reason, description: description.trim() } });
      await this.bookingRepository.addHistory(tx, id, BookingStatus.CONFIRMED, BookingStatus.DISPUTED, memberId, `문제 신고 · ${DISPUTE_REASON_LABEL[reason]}`);
      return b;
    });
    this.publish(['trade.disputed'], b, memberId);
    return this.bookingService.detail(id, memberId);
  }
}
