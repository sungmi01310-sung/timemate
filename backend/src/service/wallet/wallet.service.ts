import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CoinLockStatus, LedgerType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { INITIAL_GRANT_COINS, LEDGER_KEY } from '../../config/coin.constants.js';
import { PaymentException } from '../../common/exception/payment.exception.js';

type Tx = Prisma.TransactionClient;

/** 코인 부족 — 409 INSUFFICIENT_BALANCE + 필요/보유 코인 정보 */
export class InsufficientCoinException extends PaymentException {
  constructor(required: number, available: number) {
    super('INSUFFICIENT_BALANCE', `사용 가능한 Time Coin 이 부족해요. (필요 ${required} TC / 사용 가능 ${available} TC)`);
  }
}

/** 코인 수량 검증 — 양의 정수만 (float·음수·범위 초과 차단). 금액은 항상 예약 스냅샷에서 온다 */
export function assertCoinAmount(amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1000) {
    throw new PaymentException('INVALID_COIN_AMOUNT', '코인 수량이 올바르지 않아요.');
  }
}

/**
 * 지갑 서비스 — 코인 잔액을 바꾸는 "유일한" 곳
 *
 * 규칙
 * 1. 잔액을 바꾸는 메서드는 모두 tx(트랜잭션 클라이언트)를 받는다.
 *    → 호출한 쪽(TradeService 등)의 트랜잭션 안에서 예약 상태 변경과 함께 커밋/롤백된다.
 * 2. 잔액 변경은 "조건부 원자적 업데이트"로 한다.
 *    UPDATE ... SET available = available - n WHERE id = ? AND available >= n
 *    → 조회 후 계산해서 덮어쓰지 않으므로 동시 요청에도 음수가 될 수 없다. (DB CHECK 제약이 한 번 더 막음)
 * 3. 모든 변경은 원장(CoinLedger)에 기록하고, idempotencyKey UNIQUE 로 같은 작업의 중복 기록을 막는다.
 * 4. 일반 사용자가 잔액을 직접 바꾸는 API 는 없다.
 */
@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  /** 지갑이 없으면 만든다 (회원당 1개, memberId UNIQUE) */
  async ensureWallet(memberId: number, db: Tx | PrismaService = this.prisma) {
    try {
      return await db.wallet.upsert({ where: { memberId }, create: { memberId }, update: {} });
    } catch (e) {
      // 동시에 두 요청이 처음 만들 때: 한 쪽이 UNIQUE 충돌 → 이미 만들어진 지갑을 사용
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return db.wallet.findUniqueOrThrow({ where: { memberId } });
      }
      throw e;
    }
  }

  /**
   * 지갑 행 잠금 (SELECT ... FOR UPDATE) — memberId 오름차순으로 고정해 교착 상태를 막는다.
   * 트랜잭션이 끝날 때까지 다른 트랜잭션은 이 지갑을 바꿀 수 없다.
   */
  async lockWallets(tx: Tx, memberIds: number[]) {
    const ids = [...new Set(memberIds)].sort((a, b) => a - b);
    for (const id of ids) await this.ensureWallet(id, tx);
    await tx.$queryRaw`SELECT id FROM tbl_wallet WHERE memberId IN (${Prisma.join(ids)}) ORDER BY memberId FOR UPDATE`;
  }

  private async writeLedger(
    tx: Tx,
    walletId: number,
    entry: { type: LedgerType; availableDelta: number; lockedDelta: number; description: string; idempotencyKey: string; bookingId?: number; transactionId?: string },
  ) {
    const w = await tx.wallet.findUniqueOrThrow({ where: { id: walletId } });
    return tx.coinLedger.create({
      data: {
        walletId,
        bookingId: entry.bookingId ?? null,
        type: entry.type,
        availableDelta: entry.availableDelta,
        lockedDelta: entry.lockedDelta,
        availableBalanceAfter: w.availableBalance,
        lockedBalanceAfter: w.lockedBalance,
        description: entry.description,
        idempotencyKey: entry.idempotencyKey,
        transactionId: entry.transactionId ?? null,
      },
    });
  }

  /** 초기 지급 (회원당 1회). 이미 지급했으면 false */
  async grantInitial(tx: Tx, memberId: number, transactionId: string = randomUUID()) {
    const key = LEDGER_KEY.initialGrant(memberId);
    const wallet = await this.ensureWallet(memberId, tx);
    if (await tx.coinLedger.findUnique({ where: { idempotencyKey: key }, select: { id: true } })) return false;
    await tx.wallet.update({ where: { id: wallet.id }, data: { availableBalance: { increment: INITIAL_GRANT_COINS } } });
    await this.writeLedger(tx, wallet.id, {
      type: LedgerType.INITIAL_GRANT,
      availableDelta: INITIAL_GRANT_COINS,
      lockedDelta: 0,
      description: `신규 회원 초기 지급 ${INITIAL_GRANT_COINS} TC`,
      idempotencyKey: key, // 동시에 두 번 실행돼도 UNIQUE 충돌로 한 쪽은 롤백
      transactionId,
    });
    return true;
  }

  /**
   * 회원 탈퇴 — 남은 사용 가능 코인 소멸 (STEP 10 승인 정책). 호출 전에 lockWallets 필요.
   * 잠긴 코인이 있으면 탈퇴할 수 없다 (호출자가 먼저 확인하지만 여기서도 한 번 더 막는다).
   * 원장에 WITHDRAWAL_FORFEIT 으로 남기며, 회원당 1회 (idempotencyKey). 소멸한 코인 수를 반환
   */
  async forfeitForWithdrawal(tx: Tx, memberId: number) {
    const wallet = await this.ensureWallet(memberId, tx);
    const w = await tx.wallet.findUniqueOrThrow({ where: { id: wallet.id } });
    if (w.lockedBalance > 0) throw new ConflictException('잠긴 코인이 있어 탈퇴할 수 없어요.');
    if (w.availableBalance === 0) return 0;
    const updated = await tx.wallet.updateMany({ where: { id: w.id, availableBalance: w.availableBalance }, data: { availableBalance: 0 } });
    if (updated.count === 0) throw new ConflictException('코인 잔액이 바뀌었어요. 다시 시도해 주세요.');
    await this.writeLedger(tx, w.id, {
      type: LedgerType.WITHDRAWAL_FORFEIT,
      availableDelta: -w.availableBalance,
      lockedDelta: 0,
      description: `회원 탈퇴 · 남은 코인 ${w.availableBalance} TC 소멸`,
      idempotencyKey: LEDGER_KEY.withdrawForfeit(memberId),
      transactionId: randomUUID(),
    });
    return w.availableBalance;
  }

  /** 거래 확정: 사용 가능 → 잠금 (호출 전에 lockWallets 필요) */
  async lockForBooking(tx: Tx, p: { bookingId: number; memberId: number; amount: number; title: string; transactionId: string }) {
    assertCoinAmount(p.amount);
    if (await tx.coinLock.findUnique({ where: { bookingId: p.bookingId }, select: { id: true } })) {
      throw new PaymentException('COIN_ALREADY_LOCKED', '이미 코인이 잠긴 거래예요.');
    }
    const wallet = await tx.wallet.findUniqueOrThrow({ where: { memberId: p.memberId } });
    const { count } = await tx.wallet.updateMany({
      where: { id: wallet.id, availableBalance: { gte: p.amount } },
      data: { availableBalance: { decrement: p.amount }, lockedBalance: { increment: p.amount } },
    });
    if (count === 0) throw new InsufficientCoinException(p.amount, wallet.availableBalance);

    await tx.coinLock.create({ data: { bookingId: p.bookingId, walletId: wallet.id, amount: p.amount } }); // bookingId UNIQUE → 중복 LOCK 불가
    await this.writeLedger(tx, wallet.id, {
      type: LedgerType.LOCK,
      availableDelta: -p.amount,
      lockedDelta: p.amount,
      description: `거래 확정 · ${p.title}`,
      idempotencyKey: LEDGER_KEY.lock(p.bookingId),
      bookingId: p.bookingId,
      transactionId: p.transactionId,
    });
  }

  /** 취소: 잠금 → 사용 가능 반환. 잠긴 코인이 없으면 null (확정 전 취소) */
  async refundBooking(tx: Tx, bookingId: number, title: string, transactionId: string) {
    const lock = await tx.coinLock.findUnique({ where: { bookingId } });
    if (!lock) return null;
    const { count } = await tx.coinLock.updateMany({
      where: { id: lock.id, status: CoinLockStatus.LOCKED },
      data: { status: CoinLockStatus.RELEASED, releasedAt: new Date() },
    });
    if (count === 0) {
      throw lock.status === CoinLockStatus.SETTLED
        ? new PaymentException('ALREADY_SETTLED', '이미 정산된 거래예요.')
        : new PaymentException('ALREADY_REFUNDED', '이미 반환된 거래예요.');
    }

    const updated = await tx.wallet.updateMany({
      where: { id: lock.walletId, lockedBalance: { gte: lock.amount } },
      data: { lockedBalance: { decrement: lock.amount }, availableBalance: { increment: lock.amount } },
    });
    if (updated.count === 0) throw new ConflictException('잠긴 코인 정보가 일치하지 않아 반환할 수 없어요.');
    await this.writeLedger(tx, lock.walletId, {
      type: LedgerType.REFUND,
      availableDelta: lock.amount,
      lockedDelta: -lock.amount,
      description: `거래 취소 · 코인 반환 · ${title}`,
      idempotencyKey: LEDGER_KEY.refund(bookingId),
      bookingId,
      transactionId,
    });
    return lock.amount;
  }

  /** 정산: 신청자 잠금 코인 → 제공자 사용 가능 코인 (호출 전에 두 지갑 lockWallets 필요) */
  async settleBooking(tx: Tx, p: { bookingId: number; requesterId: number; providerId: number; title: string; transactionId: string }) {
    const lock = await tx.coinLock.findUnique({ where: { bookingId: p.bookingId } });
    if (!lock) throw new ConflictException('잠긴 코인이 없어 정산할 수 없어요.');
    const { count } = await tx.coinLock.updateMany({
      where: { id: lock.id, status: CoinLockStatus.LOCKED },
      data: { status: CoinLockStatus.SETTLED, settledAt: new Date() },
    });
    if (count === 0) {
      throw lock.status === CoinLockStatus.RELEASED
        ? new PaymentException('ALREADY_REFUNDED', '이미 반환된 거래예요.')
        : new PaymentException('ALREADY_SETTLED', '이미 정산된 거래예요.');
    }

    const payer = await tx.wallet.updateMany({
      where: { id: lock.walletId, lockedBalance: { gte: lock.amount } },
      data: { lockedBalance: { decrement: lock.amount }, totalSpent: { increment: lock.amount } },
    });
    if (payer.count === 0) throw new ConflictException('잠긴 코인 정보가 일치하지 않아 정산할 수 없어요.');
    const payee = await tx.wallet.update({
      where: { memberId: p.providerId },
      data: { availableBalance: { increment: lock.amount }, totalEarned: { increment: lock.amount } },
    });

    await this.writeLedger(tx, lock.walletId, {
      type: LedgerType.SETTLE_SPEND,
      availableDelta: 0,
      lockedDelta: -lock.amount,
      description: `재능 이용 완료 · ${p.title}`,
      idempotencyKey: LEDGER_KEY.settleOut(p.bookingId),
      bookingId: p.bookingId,
      transactionId: p.transactionId,
    });
    await this.writeLedger(tx, payee.id, {
      type: LedgerType.SETTLE_EARN,
      availableDelta: lock.amount,
      lockedDelta: 0,
      description: `재능 제공 완료 · ${p.title}`,
      idempotencyKey: LEDGER_KEY.settleIn(p.bookingId),
      bookingId: p.bookingId,
      transactionId: p.transactionId,
    });
    // bookingId UNIQUE → 거래당 정산 1번
    await tx.settlement.create({ data: { bookingId: p.bookingId, requesterId: p.requesterId, providerId: p.providerId, amount: lock.amount } });
    return lock.amount;
  }
}
