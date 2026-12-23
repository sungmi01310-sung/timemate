import { ConflictException, Injectable } from '@nestjs/common';
import { BookingStatus, DisputeReason, Prisma, type Booking } from '@prisma/client';
import { BookingRepository } from '../../repository/booking/booking.repository.js';
import { WalletService } from '../wallet/wallet.service.js';
import { BookingService, RACE_MESSAGE, STATUS_LABEL } from './booking.service.js';
import { type TradeEventName } from './trade.events.js';
import { OutboxService } from '../payment/outbox.service.js';
import { PaymentTransaction } from '../payment/payment-transaction.service.js';
import { PaymentMetrics } from '../payment/payment-metrics.service.js';
import { PaymentException } from '../../common/exception/payment.exception.js';
import { PAYMENT_OPERATION } from '../../config/payment.constants.js';

type Tx = Prisma.TransactionClient;

export const DISPUTE_REASON_LABEL: Record<DisputeReason, string> = {
  NO_SHOW: '상대방이 나타나지 않았어요',
  NOT_AS_DESCRIBED: '안내된 내용과 달랐어요',
  INCOMPLETE: '약속한 시간·내용을 다 채우지 못했어요',
  MISCONDUCT: '부적절한 언행이 있었어요',
  OTHER: '기타',
};

const notFound = () => new PaymentException('TRADE_NOT_FOUND', '신청 내역을 찾을 수 없어요.');
const invalid = (message: string) => new PaymentException('INVALID_TRADE_STATUS', message);
const race = () => new PaymentException('TRANSACTION_CONFLICT', RACE_MESSAGE);

/** 결과 요약 — 멱등성 기록에 저장되어 같은 키 재전송 때 그대로 돌려준다 */
type ConfirmResult = { locked: number };
type CompleteResult = { settled: boolean; changed: boolean };
type CancelResult = { refunded: number | null };

/**
 * 거래 서비스 — 확정(LOCK)·완료 확인(정산)·취소(반환)·문제 신고
 *
 * 모든 메서드는 PaymentTransaction.run() 안의 "하나의 트랜잭션"에서 처리한다.
 *   [멱등성 기록] → 예약 행 잠금 → 상태 검증 → 지갑 행 잠금(memberId 오름차순) → 코인 이동 + 원장(transactionId)
 *   → 예약 상태 조건부 변경 → 이력 + 시스템 메시지 → Outbox 이벤트 → [멱등성 결과] → 커밋
 * 중간에 어떤 오류가 나도 전부 롤백된다. 실시간 전달은 커밋 후 Outbox 워커가 한다 (트랜잭션 안에서 소켓 전송 없음).
 * 회원 ID 는 JWT 에서만, 코인 금액은 DB 에 저장된 예약 스냅샷(requiredTimeCoin)에서만 가져온다.
 */
@Injectable()
export class TradeService {
  constructor(
    private readonly bookingRepository: BookingRepository,
    private readonly walletService: WalletService,
    private readonly bookingService: BookingService,
    private readonly payment: PaymentTransaction,
    private readonly outbox: OutboxService,
    private readonly metrics: PaymentMetrics,
  ) {}

  /** 예약 행을 잠그고 당사자인지 확인 (당사자가 아니면 존재 여부도 알려주지 않음) */
  private async lockAsParty(tx: Tx, id: number, memberId: number) {
    const b = await this.bookingRepository.lockBooking(tx, id);
    if (!b || (b.requesterId !== memberId && b.providerId !== memberId)) throw notFound();
    return b;
  }

  /** 같은 트랜잭션에서 이벤트 기록 (버전 = 상태 이력 id) */
  private async record(
    tx: Tx,
    b: Pick<Booking, 'id' | 'requesterId' | 'providerId'>,
    version: number,
    status: BookingStatus,
    actorId: number,
    events: TradeEventName[],
    walletMembers: number[] = [],
  ) {
    for (const eventType of events) {
      await this.outbox.add(tx, { eventType, bookingId: b.id, version, memberIds: [b.requesterId, b.providerId], actorId, status });
    }
    for (const memberId of walletMembers) {
      // 지갑 이벤트는 본인 개인 방에만 (잔액 숫자는 넣지 않음)
      await this.outbox.add(tx, { eventType: 'wallet.updated', bookingId: b.id, version, memberIds: [memberId], actorId, status });
    }
  }

  // ───────────────────────── 거래 확정 (코인 LOCK) ─────────────────────────

  async confirm(id: number, memberId: number, idempotencyKey?: string, now = new Date()) {
    const run = await this.payment.run<ConfirmResult>(
      { memberId, operation: PAYMENT_OPERATION.confirm, bookingId: id, idempotencyKey },
      async (tx, transactionId) => {
        const b = await this.lockAsParty(tx, id, memberId);
        if (b.providerId === memberId) throw new PaymentException('FORBIDDEN', '신청한 회원만 거래를 확정할 수 있어요.');
        if (b.status === BookingStatus.CONFIRMED || b.status === BookingStatus.COMPLETED || b.status === BookingStatus.DISPUTED) {
          throw new PaymentException('COIN_ALREADY_LOCKED', `이미 확정된 거래예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
        }
        if (b.status !== BookingStatus.ACCEPTED) throw invalid(`확정할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
        if (b.startAt.getTime() <= now.getTime()) throw invalid('시작 시간이 지난 신청은 확정할 수 없어요.');

        // 지갑 행 잠금 → 잔액 조건부 차감(사용 가능 → 잠금) + CoinLock + 원장
        await this.walletService.lockWallets(tx, [b.requesterId]);
        await this.walletService.lockForBooking(tx, { bookingId: b.id, memberId: b.requesterId, amount: b.requiredTimeCoin, title: b.talentTitle, transactionId });

        const { count } = await tx.booking.updateMany({
          where: { id, status: BookingStatus.ACCEPTED },
          data: { status: BookingStatus.CONFIRMED, confirmedAt: now },
        });
        if (count === 0) throw race();
        const h = await this.bookingRepository.addHistory(tx, id, BookingStatus.ACCEPTED, BookingStatus.CONFIRMED, memberId, `${b.requiredTimeCoin} TC 잠금`);
        await this.record(tx, b, h.id, BookingStatus.CONFIRMED, memberId, ['trade.confirmed'], [b.requesterId]);
        this.metrics.inc('locks');
        return { locked: b.requiredTimeCoin };
      },
    );
    return { ...run, booking: await this.bookingService.detail(id, memberId) };
  }

  // ───────────────────────── 완료 확인 → 양측 확인 시 정산 ─────────────────────────

  async complete(id: number, memberId: number, idempotencyKey?: string, now = new Date()) {
    const run = await this.payment.run<CompleteResult>(
      { memberId, operation: PAYMENT_OPERATION.complete, bookingId: id, idempotencyKey },
      async (tx, transactionId) => {
        const b = await this.lockAsParty(tx, id, memberId);
        // 이미 정산된 거래에 다시 요청 → 아무것도 바꾸지 않고 현재 상태 반환 (멱등)
        if (b.status === BookingStatus.COMPLETED) return { settled: false, changed: false };
        if (b.status === BookingStatus.DISPUTED) throw invalid('문제 신고가 접수된 거래는 정산이 보류돼요. 운영자 확인 후 처리됩니다.');
        if (b.status === BookingStatus.CANCELLED) throw new PaymentException('ALREADY_REFUNDED', '취소된 거래예요.');
        if (b.status !== BookingStatus.CONFIRMED) throw invalid(`완료 확인을 할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
        if (b.startAt.getTime() > now.getTime()) throw invalid('예약 시작 시각 이후에 완료 확인을 할 수 있어요.');

        const isRequester = b.requesterId === memberId;
        const mine = isRequester ? b.requesterCompletedAt : b.providerCompletedAt;
        if (mine) return { settled: false, changed: false }; // 본인은 이미 확인함 (멱등)

        // "내 확인 시각이 아직 비어 있을 때만" 기록 → 같은 사람이 동시에 두 번 눌러도 1번만 반영
        const markArgs: Prisma.BookingUpdateManyArgs = isRequester
          ? { where: { id, status: BookingStatus.CONFIRMED, requesterCompletedAt: null }, data: { requesterCompletedAt: now } }
          : { where: { id, status: BookingStatus.CONFIRMED, providerCompletedAt: null }, data: { providerCompletedAt: now } };
        const marked = await tx.booking.updateMany(markArgs);
        if (marked.count === 0) throw race();
        const mark = await this.bookingRepository.addHistory(
          tx,
          id,
          BookingStatus.CONFIRMED,
          BookingStatus.CONFIRMED,
          memberId,
          isRequester ? '신청자 완료 확인' : '제공자 완료 확인',
        );

        const other = isRequester ? b.providerCompletedAt : b.requesterCompletedAt;
        if (!other) {
          // 한쪽만 확인 → 정산 대기 (COMPLETED 로 바꾸지 않음)
          await this.record(tx, b, mark.id, BookingStatus.CONFIRMED, memberId, ['trade.completionRequested']);
          return { settled: false, changed: true };
        }

        // 양측 모두 확인 → 같은 트랜잭션에서 정산 (예약 행 잠금이 이미 잡혀 있어 정산은 한 번만 실행된다)
        await this.walletService.lockWallets(tx, [b.requesterId, b.providerId]);
        const amount = await this.walletService.settleBooking(tx, {
          bookingId: b.id,
          requesterId: b.requesterId,
          providerId: b.providerId,
          title: b.talentTitle,
          transactionId,
        });
        const done = await tx.booking.updateMany({
          where: { id, status: BookingStatus.CONFIRMED },
          data: { status: BookingStatus.COMPLETED, completedAt: now },
        });
        if (done.count === 0) throw race();
        const h = await this.bookingRepository.addHistory(tx, id, BookingStatus.CONFIRMED, BookingStatus.COMPLETED, memberId, `양측 완료 확인 · ${amount} TC 정산`);
        await this.record(tx, b, h.id, BookingStatus.COMPLETED, memberId, ['trade.completed'], [b.requesterId, b.providerId]);
        this.metrics.inc('settlements');
        return { settled: true, changed: true };
      },
    );
    return { ...run, booking: await this.bookingService.detail(id, memberId) };
  }

  // ───────────────────────── 취소 (확정 후면 코인 반환) ─────────────────────────

  async cancel(id: number, memberId: number, reason?: string, idempotencyKey?: string, now = new Date()) {
    const trimmed = reason?.trim() || null;
    const run = await this.payment.run<CancelResult>(
      { memberId, operation: PAYMENT_OPERATION.cancel, bookingId: id, idempotencyKey, body: { reason: trimmed } },
      async (tx, transactionId) => {
        const b = await this.lockAsParty(tx, id, memberId);
        const isProvider = b.providerId === memberId;

        if (b.status === BookingStatus.PENDING || b.status === BookingStatus.ACCEPTED) {
          if (isProvider) {
            throw new PaymentException('FORBIDDEN', '확정 전 신청은 신청한 회원만 취소할 수 있어요. 제공자는 수락 전 거절을 이용해 주세요.');
          }
        } else if (b.status === BookingStatus.CANCELLED) {
          const lock = await tx.coinLock.findUnique({ where: { bookingId: id }, select: { status: true } });
          throw lock
            ? new PaymentException('ALREADY_REFUNDED', '이미 취소되어 코인이 반환된 거래예요.')
            : invalid('이미 취소된 신청이에요.');
        } else if (b.status === BookingStatus.COMPLETED) {
          throw new PaymentException('ALREADY_SETTLED', '정산이 끝난 거래는 취소할 수 없어요.');
        } else if (b.status !== BookingStatus.CONFIRMED) {
          throw invalid(`취소할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
        }
        if (b.startAt.getTime() <= now.getTime()) {
          throw invalid('이미 시작 시간이 지나 취소할 수 없어요. 문제가 있었다면 문제 신고를 이용해 주세요.');
        }

        // 확정된 거래 → 잠긴 코인 전액 반환 (위약금 없음 — STEP 8 승인 정책)
        let refunded: number | null = null;
        if (b.status === BookingStatus.CONFIRMED) {
          await this.walletService.lockWallets(tx, [b.requesterId]);
          refunded = await this.walletService.refundBooking(tx, b.id, b.talentTitle, transactionId);
        }

        const { count } = await tx.booking.updateMany({
          where: { id, status: b.status },
          data: { status: BookingStatus.CANCELLED, cancelledAt: now },
        });
        if (count === 0) throw race();
        const note = refunded ? `${trimmed ? `${trimmed} · ` : ''}${refunded} TC 반환` : trimmed;
        const h = await this.bookingRepository.addHistory(tx, id, b.status, BookingStatus.CANCELLED, memberId, note);
        await this.record(tx, b, h.id, BookingStatus.CANCELLED, memberId, ['trade.cancelled'], refunded ? [b.requesterId] : []);
        if (refunded) this.metrics.inc('refunds');
        return { refunded };
      },
    );
    return { ...run, booking: await this.bookingService.detail(id, memberId) };
  }

  // ───────────────────────── 문제 신고 (정산 보류) ─────────────────────────

  async dispute(id: number, memberId: number, reason: DisputeReason, description: string, now = new Date()) {
    await this.payment.run<{ disputed: true }>({ memberId, operation: PAYMENT_OPERATION.dispute, bookingId: id }, async (tx) => {
      const b = await this.lockAsParty(tx, id, memberId);
      if (b.status === BookingStatus.COMPLETED) throw new PaymentException('ALREADY_SETTLED', '정산이 끝난 거래는 문제 신고를 할 수 없어요.');
      if (b.status !== BookingStatus.CONFIRMED) throw invalid(`문제 신고를 할 수 없는 상태예요. (현재 상태: ${STATUS_LABEL[b.status]})`);
      if (b.startAt.getTime() > now.getTime()) throw invalid('시작 전에는 문제 신고 대신 거래를 취소할 수 있어요.');
      const mine = b.requesterId === memberId ? b.requesterCompletedAt : b.providerCompletedAt;
      if (mine) throw new ConflictException('이미 완료 확인을 한 거래예요.');

      const { count } = await tx.booking.updateMany({ where: { id, status: BookingStatus.CONFIRMED }, data: { status: BookingStatus.DISPUTED } });
      if (count === 0) throw race();
      // bookingId UNIQUE → 거래당 신고 1건. 코인은 LOCKED 상태 그대로 보류된다.
      await tx.tradeDispute.create({ data: { bookingId: id, reportedById: memberId, reason, description: description.trim() } });
      const h = await this.bookingRepository.addHistory(tx, id, BookingStatus.CONFIRMED, BookingStatus.DISPUTED, memberId, `문제 신고 · ${DISPUTE_REASON_LABEL[reason]}`);
      await this.record(tx, b, h.id, BookingStatus.DISPUTED, memberId, ['trade.disputed']);
      return { disputed: true };
    });
    return this.bookingService.detail(id, memberId);
  }
}
