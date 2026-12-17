import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TradeService } from './trade.service.js';
import { InsufficientCoinException } from '../wallet/wallet.service.js';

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

function setup(booking: Partial<typeof base> | null) {
  const tx = {
    booking: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    tradeDispute: { create: vi.fn() },
  };
  const bookingRepo = {
    transaction: vi.fn((fn: (t: unknown) => unknown) => fn(tx)),
    lockBooking: vi.fn().mockResolvedValue(booking ? { ...base, ...booking } : null),
    addHistory: vi.fn(),
  };
  const wallet = {
    lockWallets: vi.fn(),
    lockForBooking: vi.fn(),
    refundBooking: vi.fn().mockResolvedValue(2),
    settleBooking: vi.fn().mockResolvedValue(2),
  };
  const bookingService = { detail: vi.fn().mockResolvedValue({ id: 7, requiredTimeCoin: 2, status: 'X' }) };
  const events = { emit: vi.fn() };
  const service = new TradeService(bookingRepo as never, wallet as never, bookingService as never, events as never);
  return { service, tx, bookingRepo, wallet, events };
}

describe('TradeService.confirm (코인 LOCK)', () => {
  it('신청자 확정: 지갑 잠금 → LOCK → ACCEPTED→CONFIRMED 조건부 변경 → 이력 → 커밋 후 이벤트', async () => {
    const { service, tx, bookingRepo, wallet, events } = setup({});
    await service.confirm(7, 20, NOW);
    expect(wallet.lockWallets).toHaveBeenCalledWith(tx, [20]);
    expect(wallet.lockForBooking).toHaveBeenCalledWith(tx, { bookingId: 7, memberId: 20, amount: 2, title: '영상 편집' });
    expect(tx.booking.updateMany).toHaveBeenCalledWith({ where: { id: 7, status: 'ACCEPTED' }, data: { status: 'CONFIRMED', confirmedAt: NOW } });
    expect(bookingRepo.addHistory).toHaveBeenCalledWith(tx, 7, 'ACCEPTED', 'CONFIRMED', 20, '2 TC 잠금');
    expect(events.emit.mock.calls.map((c) => c[0])).toEqual(['trade.confirmed', 'wallet.updated']);
  });

  it('제공자는 403, 제3자는 404', async () => {
    await expect(setup({}).service.confirm(7, 10, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup({}).service.confirm(7, 99, NOW)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('이미 확정(중복 확정)·시작 시간 지남 → 409, 코인은 건드리지 않음', async () => {
    const dup = setup({ status: 'CONFIRMED' });
    await expect(dup.service.confirm(7, 20, NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(dup.wallet.lockForBooking).not.toHaveBeenCalled();
    const late = setup({ startAt: PAST });
    await expect(late.service.confirm(7, 20, NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(late.wallet.lockForBooking).not.toHaveBeenCalled();
  });

  it('코인 부족 → 예외 전파(롤백), 상태 변경·이벤트 없음', async () => {
    const { service, tx, wallet, events } = setup({});
    wallet.lockForBooking.mockRejectedValueOnce(new InsufficientCoinException(2, 1));
    await expect(service.confirm(7, 20, NOW)).rejects.toBeInstanceOf(InsufficientCoinException);
    expect(tx.booking.updateMany).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('교착 상태(P2034)는 1번만 재시도', async () => {
    const { service, bookingRepo } = setup({});
    const deadlock = new Prisma.PrismaClientKnownRequestError('deadlock', { code: 'P2034', clientVersion: 'test' });
    bookingRepo.transaction.mockRejectedValueOnce(deadlock).mockRejectedValueOnce(deadlock);
    await expect(service.confirm(7, 20, NOW)).rejects.toBe(deadlock);
    expect(bookingRepo.transaction).toHaveBeenCalledTimes(2);
  });

  it('UNIQUE 충돌(P2002, 이미 처리됨)은 롤백 후 409', async () => {
    const { service, bookingRepo, events } = setup({});
    bookingRepo.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }));
    await expect(service.confirm(7, 20, NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('TradeService.complete (완료 확인 → 정산)', () => {
  const confirmed = { status: 'CONFIRMED', startAt: PAST };

  it('한쪽만 확인: 본인 시각만 기록, 정산·COMPLETED 없음', async () => {
    const { service, tx, wallet, events } = setup(confirmed);
    const r = await service.complete(7, 20, NOW);
    expect(r.settled).toBe(false);
    expect(tx.booking.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: 'CONFIRMED', requesterCompletedAt: null },
      data: { requesterCompletedAt: NOW },
    });
    expect(wallet.settleBooking).not.toHaveBeenCalled();
    expect(events.emit.mock.calls.map((c) => c[0])).toEqual(['trade.completionRequested']);
  });

  it('상대가 이미 확인 → 두 지갑 잠금 후 정산, CONFIRMED→COMPLETED', async () => {
    const { service, tx, wallet, bookingRepo } = setup({ ...confirmed, requesterCompletedAt: PAST });
    const r = await service.complete(7, 10, NOW);
    expect(r.settled).toBe(true);
    expect(wallet.lockWallets).toHaveBeenCalledWith(tx, [20, 10]);
    expect(wallet.settleBooking).toHaveBeenCalledTimes(1);
    expect(tx.booking.updateMany).toHaveBeenLastCalledWith({ where: { id: 7, status: 'CONFIRMED' }, data: { status: 'COMPLETED', completedAt: NOW } });
    expect(bookingRepo.addHistory).toHaveBeenLastCalledWith(tx, 7, 'CONFIRMED', 'COMPLETED', 10, '양측 완료 확인 · 2 TC 정산');
  });

  it('중복 정산 방지: 이미 COMPLETED / 본인 이미 확인 → 아무것도 바꾸지 않음', async () => {
    for (const b of [{ status: 'COMPLETED', startAt: PAST }, { ...confirmed, requesterCompletedAt: PAST }]) {
      const { service, tx, wallet, events } = setup(b);
      const r = await service.complete(7, 20, NOW);
      expect(r.settled).toBe(false);
      expect(tx.booking.updateMany).not.toHaveBeenCalled();
      expect(wallet.settleBooking).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    }
  });

  it('분쟁 중·시작 전 → 409', async () => {
    await expect(setup({ status: 'DISPUTED', startAt: PAST }).service.complete(7, 20, NOW)).rejects.toBeInstanceOf(ConflictException);
    await expect(setup({ status: 'CONFIRMED' }).service.complete(7, 20, NOW)).rejects.toBeInstanceOf(ConflictException);
  });

  it('동시에 같은 사람이 눌러 조건부 기록이 0건 → 409', async () => {
    const { service, tx, wallet } = setup(confirmed);
    tx.booking.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.complete(7, 20, NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(wallet.settleBooking).not.toHaveBeenCalled();
  });
});

describe('TradeService.cancel (취소·반환)', () => {
  it('CONFIRMED 시작 전 취소: 제공자도 가능, 잠긴 코인 반환 + 이력에 반환 기록', async () => {
    const { service, tx, wallet, bookingRepo } = setup({ status: 'CONFIRMED' });
    const r = await service.cancel(7, 10, '사정이 생겼어요', NOW);
    expect(r.refunded).toBe(2);
    expect(wallet.lockWallets).toHaveBeenCalledWith(tx, [20]);
    expect(wallet.refundBooking).toHaveBeenCalledWith(tx, 7, '영상 편집');
    expect(bookingRepo.addHistory).toHaveBeenCalledWith(tx, 7, 'CONFIRMED', 'CANCELLED', 10, '사정이 생겼어요 · 2 TC 반환');
  });

  it('PENDING·ACCEPTED 취소는 신청자만, 반환 없음', async () => {
    await expect(setup({ status: 'PENDING' }).service.cancel(7, 10, undefined, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    const { service, wallet } = setup({ status: 'ACCEPTED' });
    const r = await service.cancel(7, 20, undefined, NOW);
    expect(r.refunded).toBeNull();
    expect(wallet.refundBooking).not.toHaveBeenCalled();
  });

  it('시작 후·이미 취소/완료 → 409 (중복 반환 차단)', async () => {
    for (const b of [{ status: 'CONFIRMED', startAt: PAST }, { status: 'CANCELLED' }, { status: 'COMPLETED' }]) {
      const { service, wallet } = setup(b);
      await expect(service.cancel(7, 20, undefined, NOW)).rejects.toBeInstanceOf(ConflictException);
      expect(wallet.refundBooking).not.toHaveBeenCalled();
    }
  });
});

describe('TradeService.dispute (문제 신고)', () => {
  it('시작 후 CONFIRMED → DISPUTED + 신고 저장, 코인은 그대로', async () => {
    const { service, tx, wallet } = setup({ status: 'CONFIRMED', startAt: PAST });
    await service.dispute(7, 20, 'NO_SHOW', '  연락이 없었어요  ', NOW);
    expect(tx.booking.updateMany).toHaveBeenCalledWith({ where: { id: 7, status: 'CONFIRMED' }, data: { status: 'DISPUTED' } });
    expect(tx.tradeDispute.create).toHaveBeenCalledWith({ data: { bookingId: 7, reportedById: 20, reason: 'NO_SHOW', description: '연락이 없었어요' } });
    expect(wallet.refundBooking).not.toHaveBeenCalled();
    expect(wallet.settleBooking).not.toHaveBeenCalled();
  });

  it('시작 전·본인 완료 확인 후·이미 분쟁 → 409', async () => {
    const cases = [{ status: 'CONFIRMED' }, { status: 'CONFIRMED', startAt: PAST, requesterCompletedAt: PAST }, { status: 'DISPUTED', startAt: PAST }];
    for (const b of cases) {
      await expect(setup(b).service.dispute(7, 20, 'OTHER', '설명입니다', NOW)).rejects.toBeInstanceOf(ConflictException);
    }
  });
});
