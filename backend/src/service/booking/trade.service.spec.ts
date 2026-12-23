import { ConflictException } from '@nestjs/common';
import { TradeService } from './trade.service.js';
import { InsufficientCoinException } from '../wallet/wallet.service.js';
import { PaymentException } from '../../common/exception/payment.exception.js';

const NOW = new Date('2026-12-20T12:00:00Z');
const FUTURE = new Date('2026-12-22T10:00:00Z');
const PAST = new Date('2026-12-20T10:00:00Z');

const base = {
  id: 7,
  requesterId: 20,
  providerId: 10,
  status: 'ACCEPTED',
  startAt: FUTURE,
  requiredTimeCoin: 2,
  talentTitle: '영상 편집',
  requesterCompletedAt: null as Date | null,
  providerCompletedAt: null as Date | null,
};

/**
 * PaymentTransaction 은 단순 실행기로 대체한다 (재시도·멱등성은 payment-transaction.service.spec / 실제 DB E2E 에서 검증).
 * 여기서는 거래 규칙(상태 검증·잠금 순서·금액·이벤트 기록)만 확인한다.
 */
function setup(
  booking: Partial<typeof base> | null,
  lock: { status: string } | null = null,
) {
  const tx = {
    booking: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    tradeDispute: { create: vi.fn() },
    coinLock: { findUnique: vi.fn().mockResolvedValue(lock) },
  };
  let historyId = 100;
  const bookingRepo = {
    lockBooking: vi
      .fn()
      .mockResolvedValue(booking ? { ...base, ...booking } : null),
    addHistory: vi.fn(async () => ({ id: ++historyId })),
  };
  const wallet = {
    lockWallets: vi.fn(),
    lockForBooking: vi.fn(),
    refundBooking: vi.fn().mockResolvedValue(2),
    settleBooking: vi.fn().mockResolvedValue(2),
  };
  const bookingService = {
    detail: vi
      .fn()
      .mockResolvedValue({ id: 7, requiredTimeCoin: 2, status: 'X' }),
  };
  const payment = {
    run: vi.fn(
      (_ctx: unknown, fn: (t: unknown, id: string) => Promise<unknown>) =>
        fn(tx, 'tx-1').then((result) => ({
          result,
          replayed: false,
          transactionId: 'tx-1',
        })),
    ),
  };
  const outbox = { add: vi.fn(), kick: vi.fn() };
  const metrics = { inc: vi.fn() };
  const service = new TradeService(
    bookingRepo as never,
    wallet as never,
    bookingService as never,
    payment as never,
    outbox as never,
    metrics as never,
  );
  const eventTypes = () => outbox.add.mock.calls.map((c) => c[1].eventType);
  return {
    service,
    tx,
    bookingRepo,
    wallet,
    payment,
    outbox,
    metrics,
    eventTypes,
  };
}

const code = (p: Promise<unknown>, expected: string) =>
  expect(p).rejects.toSatisfy(
    (e: unknown) => e instanceof PaymentException && e.code === expected,
  );

describe('TradeService.confirm (코인 LOCK)', () => {
  it('신청자 확정: 지갑 잠금 → LOCK(transactionId) → ACCEPTED→CONFIRMED → 이력 → Outbox 기록', async () => {
    const { service, tx, bookingRepo, wallet, payment, outbox, eventTypes } =
      setup({});
    const r = await service.confirm(7, 20, 'key-12345678', NOW);
    expect(payment.run.mock.calls[0][0]).toMatchObject({
      memberId: 20,
      operation: 'booking.confirm',
      bookingId: 7,
      idempotencyKey: 'key-12345678',
    });
    expect(wallet.lockWallets).toHaveBeenCalledWith(tx, [20]);
    expect(wallet.lockForBooking).toHaveBeenCalledWith(tx, {
      bookingId: 7,
      memberId: 20,
      amount: 2,
      title: '영상 편집',
      transactionId: 'tx-1',
    });
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: 'ACCEPTED' },
      data: { status: 'CONFIRMED', confirmedAt: NOW },
    });
    expect(bookingRepo.addHistory).toHaveBeenCalledWith(
      tx,
      7,
      'ACCEPTED',
      'CONFIRMED',
      20,
      '2 TC 잠금',
    );
    expect(eventTypes()).toEqual(['trade.confirmed', 'wallet.updated']);
    // 이벤트 버전 = 상태 이력 id, 지갑 이벤트는 본인에게만
    expect(outbox.add.mock.calls[0][1]).toMatchObject({
      bookingId: 7,
      version: 101,
      memberIds: [20, 10],
      status: 'CONFIRMED',
    });
    expect(outbox.add.mock.calls[1][1]).toMatchObject({ memberIds: [20] });
    expect(r.result).toEqual({ locked: 2 });
    expect(r.transactionId).toBe('tx-1');
  });

  it('제공자는 FORBIDDEN, 제3자는 TRADE_NOT_FOUND', async () => {
    await code(setup({}).service.confirm(7, 10, undefined, NOW), 'FORBIDDEN');
    await code(
      setup({}).service.confirm(7, 99, undefined, NOW),
      'TRADE_NOT_FOUND',
    );
    await code(
      setup(null).service.confirm(7, 20, undefined, NOW),
      'TRADE_NOT_FOUND',
    );
  });

  it('이미 확정·완료·분쟁 → COIN_ALREADY_LOCKED, 시작 시간 지남 → INVALID_TRADE_STATUS (코인 그대로)', async () => {
    for (const status of ['CONFIRMED', 'COMPLETED', 'DISPUTED']) {
      const s = setup({ status });
      await code(
        s.service.confirm(7, 20, undefined, NOW),
        'COIN_ALREADY_LOCKED',
      );
      expect(s.wallet.lockForBooking).not.toHaveBeenCalled();
    }
    const late = setup({ startAt: PAST });
    await code(
      late.service.confirm(7, 20, undefined, NOW),
      'INVALID_TRADE_STATUS',
    );
    expect(late.wallet.lockForBooking).not.toHaveBeenCalled();
  });

  it('코인 부족 → INSUFFICIENT_BALANCE 전파(롤백), 상태 변경·이벤트 없음', async () => {
    const { service, tx, wallet, outbox } = setup({});
    wallet.lockForBooking.mockRejectedValueOnce(
      new InsufficientCoinException(2, 1),
    );
    await code(service.confirm(7, 20, undefined, NOW), 'INSUFFICIENT_BALANCE');
    expect(tx.booking.updateMany).not.toHaveBeenCalled();
    expect(outbox.add).not.toHaveBeenCalled();
  });

  it('조건부 상태 변경이 0건(경쟁) → TRANSACTION_CONFLICT', async () => {
    const { service, tx, outbox } = setup({});
    tx.booking.updateMany.mockResolvedValueOnce({ count: 0 });
    await code(service.confirm(7, 20, undefined, NOW), 'TRANSACTION_CONFLICT');
    expect(outbox.add).not.toHaveBeenCalled();
  });
});

describe('TradeService.complete (완료 확인 → 정산)', () => {
  const confirmed = { status: 'CONFIRMED', startAt: PAST };

  it('한쪽만 확인: 본인 시각만 기록, 정산·COMPLETED 없음', async () => {
    const { service, tx, wallet, eventTypes } = setup(confirmed);
    const r = await service.complete(7, 20, undefined, NOW);
    expect(r.result).toEqual({ settled: false, changed: true });
    expect(tx.booking.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: 'CONFIRMED', requesterCompletedAt: null },
      data: { requesterCompletedAt: NOW },
    });
    expect(wallet.settleBooking).not.toHaveBeenCalled();
    expect(eventTypes()).toEqual(['trade.completionRequested']);
  });

  it('상대가 이미 확인 → 두 지갑 잠금 후 정산(transactionId), CONFIRMED→COMPLETED, 양측 지갑 이벤트', async () => {
    const { service, tx, wallet, bookingRepo, eventTypes, metrics } = setup({
      ...confirmed,
      requesterCompletedAt: PAST,
    });
    const r = await service.complete(7, 10, undefined, NOW);
    expect(r.result).toEqual({ settled: true, changed: true });
    expect(wallet.lockWallets).toHaveBeenCalledWith(tx, [20, 10]);
    expect(wallet.settleBooking).toHaveBeenCalledWith(tx, {
      bookingId: 7,
      requesterId: 20,
      providerId: 10,
      title: '영상 편집',
      transactionId: 'tx-1',
    });
    expect(tx.booking.updateMany).toHaveBeenLastCalledWith({
      where: { id: 7, status: 'CONFIRMED' },
      data: { status: 'COMPLETED', completedAt: NOW },
    });
    expect(bookingRepo.addHistory).toHaveBeenLastCalledWith(
      tx,
      7,
      'CONFIRMED',
      'COMPLETED',
      10,
      '양측 완료 확인 · 2 TC 정산',
    );
    expect(eventTypes()).toEqual([
      'trade.completed',
      'wallet.updated',
      'wallet.updated',
    ]);
    expect(metrics.inc).toHaveBeenCalledWith('settlements');
  });

  it('중복 정산 방지: 이미 COMPLETED / 본인 이미 확인 → 아무것도 바꾸지 않음', async () => {
    for (const b of [
      { status: 'COMPLETED', startAt: PAST },
      { ...confirmed, requesterCompletedAt: PAST },
    ]) {
      const { service, tx, wallet, outbox } = setup(b);
      const r = await service.complete(7, 20, undefined, NOW);
      expect(r.result).toEqual({ settled: false, changed: false });
      expect(tx.booking.updateMany).not.toHaveBeenCalled();
      expect(wallet.settleBooking).not.toHaveBeenCalled();
      expect(outbox.add).not.toHaveBeenCalled();
    }
  });

  it('분쟁 중·시작 전 → INVALID_TRADE_STATUS, 취소된 거래 → ALREADY_REFUNDED', async () => {
    await code(
      setup({ status: 'DISPUTED', startAt: PAST }).service.complete(
        7,
        20,
        undefined,
        NOW,
      ),
      'INVALID_TRADE_STATUS',
    );
    await code(
      setup({ status: 'CONFIRMED' }).service.complete(7, 20, undefined, NOW),
      'INVALID_TRADE_STATUS',
    );
    await code(
      setup({ status: 'CANCELLED', startAt: PAST }).service.complete(
        7,
        20,
        undefined,
        NOW,
      ),
      'ALREADY_REFUNDED',
    );
  });

  it('동시에 같은 사람이 눌러 조건부 기록이 0건 → TRANSACTION_CONFLICT, 정산 없음', async () => {
    const { service, tx, wallet } = setup(confirmed);
    tx.booking.updateMany.mockResolvedValueOnce({ count: 0 });
    await code(service.complete(7, 20, undefined, NOW), 'TRANSACTION_CONFLICT');
    expect(wallet.settleBooking).not.toHaveBeenCalled();
  });
});

describe('TradeService.cancel (취소·반환)', () => {
  it('CONFIRMED 시작 전 취소: 제공자도 가능, 잠긴 코인 전액 반환 + 이력에 반환 기록', async () => {
    const { service, tx, wallet, bookingRepo, payment, eventTypes } = setup({
      status: 'CONFIRMED',
    });
    const r = await service.cancel(7, 10, '  사정이 생겼어요 ', undefined, NOW);
    expect(r.result).toEqual({ refunded: 2 });
    expect(payment.run.mock.calls[0][0]).toMatchObject({
      operation: 'booking.cancel',
      body: { reason: '사정이 생겼어요' },
    });
    expect(wallet.lockWallets).toHaveBeenCalledWith(tx, [20]);
    expect(wallet.refundBooking).toHaveBeenCalledWith(
      tx,
      7,
      '영상 편집',
      'tx-1',
    );
    expect(bookingRepo.addHistory).toHaveBeenCalledWith(
      tx,
      7,
      'CONFIRMED',
      'CANCELLED',
      10,
      '사정이 생겼어요 · 2 TC 반환',
    );
    expect(eventTypes()).toEqual(['trade.cancelled', 'wallet.updated']);
  });

  it('PENDING·ACCEPTED 취소는 신청자만, 반환 없음', async () => {
    await code(
      setup({ status: 'PENDING' }).service.cancel(
        7,
        10,
        undefined,
        undefined,
        NOW,
      ),
      'FORBIDDEN',
    );
    const { service, wallet, eventTypes } = setup({ status: 'ACCEPTED' });
    const r = await service.cancel(7, 20, undefined, undefined, NOW);
    expect(r.result).toEqual({ refunded: null });
    expect(wallet.refundBooking).not.toHaveBeenCalled();
    expect(eventTypes()).toEqual(['trade.cancelled']);
  });

  it('중복 반환 차단: 시작 후 / 이미 취소(반환됨·반환 없음) / 정산 완료 → 각각의 코드', async () => {
    const cases: [Partial<typeof base>, { status: string } | null, string][] = [
      [{ status: 'CONFIRMED', startAt: PAST }, null, 'INVALID_TRADE_STATUS'],
      [{ status: 'CANCELLED' }, { status: 'RELEASED' }, 'ALREADY_REFUNDED'],
      [{ status: 'CANCELLED' }, null, 'INVALID_TRADE_STATUS'],
      [{ status: 'COMPLETED' }, null, 'ALREADY_SETTLED'],
    ];
    for (const [b, lock, expected] of cases) {
      const { service, wallet } = setup(b, lock);
      await code(service.cancel(7, 20, undefined, undefined, NOW), expected);
      expect(wallet.refundBooking).not.toHaveBeenCalled();
    }
  });
});

describe('TradeService.dispute (문제 신고)', () => {
  it('시작 후 CONFIRMED → DISPUTED + 신고 저장, 코인은 그대로(LOCKED 보류)', async () => {
    const { service, tx, wallet, eventTypes } = setup({
      status: 'CONFIRMED',
      startAt: PAST,
    });
    await service.dispute(7, 20, 'NO_SHOW', '  연락이 없었어요  ', NOW);
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: 'CONFIRMED' },
      data: { status: 'DISPUTED' },
    });
    expect(tx.tradeDispute.create).toHaveBeenCalledWith({
      data: {
        bookingId: 7,
        reportedById: 20,
        reason: 'NO_SHOW',
        description: '연락이 없었어요',
      },
    });
    expect(wallet.refundBooking).not.toHaveBeenCalled();
    expect(wallet.settleBooking).not.toHaveBeenCalled();
    expect(eventTypes()).toEqual(['trade.disputed']);
  });

  it('시작 전·이미 분쟁 → INVALID_TRADE_STATUS, 정산 후 → ALREADY_SETTLED, 본인 완료 확인 후 → 409', async () => {
    await code(
      setup({ status: 'CONFIRMED' }).service.dispute(
        7,
        20,
        'OTHER',
        '설명입니다',
        NOW,
      ),
      'INVALID_TRADE_STATUS',
    );
    await code(
      setup({ status: 'DISPUTED', startAt: PAST }).service.dispute(
        7,
        20,
        'OTHER',
        '설명입니다',
        NOW,
      ),
      'INVALID_TRADE_STATUS',
    );
    await code(
      setup({ status: 'COMPLETED', startAt: PAST }).service.dispute(
        7,
        20,
        'OTHER',
        '설명입니다',
        NOW,
      ),
      'ALREADY_SETTLED',
    );
    await expect(
      setup({
        status: 'CONFIRMED',
        startAt: PAST,
        requesterCompletedAt: PAST,
      }).service.dispute(7, 20, 'OTHER', '설명입니다', NOW),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
