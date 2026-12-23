import { Prisma } from '@prisma/client';
import { PaymentException } from '../../common/exception/payment.exception.js';
import {
  IdempotencyService,
  isIdempotencyUniqueViolation,
  parseIdempotencyKey,
  requestHash,
} from './idempotency.service.js';
import {
  PaymentTransaction,
  backoffMs,
  isConnectionError,
  retryKind,
} from './payment-transaction.service.js';
import { PaymentMetrics } from './payment-metrics.service.js';
import { OutboxService } from './outbox.service.js';
import { assertCoinAmount } from '../wallet/wallet.service.js';

/**
 * 결제 계층 단위 테스트 — 분기·매핑 규칙만 확인한다.
 * 실제 트랜잭션·잠금·동시성은 Mock 으로 검증할 수 없으므로 test/payment/*.e2e-spec.ts (실제 MySQL 테스트 DB) 에서 검증한다.
 */

const known = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError(`err ${code}`, {
    code,
    clientVersion: 'test',
    meta,
  });

const codeOf = (e: unknown) => (e instanceof PaymentException ? e.code : null);

describe('PaymentException', () => {
  it('기존 오류 형식 + code·retryable, HTTP 상태 매핑', () => {
    const e = new PaymentException('INSUFFICIENT_BALANCE', '부족');
    expect(e.getStatus()).toBe(409);
    expect(e.getResponse()).toEqual({
      statusCode: 409,
      message: '부족',
      error: 'CONFLICT',
      code: 'INSUFFICIENT_BALANCE',
      retryable: false,
    });
    expect(new PaymentException('IDEMPOTENCY_CONFLICT', 'x').getStatus()).toBe(
      422,
    );
    expect(new PaymentException('TRADE_NOT_FOUND', 'x').getStatus()).toBe(404);
    expect(new PaymentException('INVALID_COIN_AMOUNT', 'x').getStatus()).toBe(
      400,
    );
    const db = new PaymentException('DATABASE_ERROR', 'x');
    expect(db.getStatus()).toBe(503);
    expect((db.getResponse() as { retryable: boolean }).retryable).toBe(true);
  });
});

describe('assertCoinAmount', () => {
  it.each([0, -1, 1.5, Number.NaN, 1001, 2 ** 60])(
    '%s → INVALID_COIN_AMOUNT',
    (v) => {
      expect(() => assertCoinAmount(v)).toThrow(PaymentException);
    },
  );
  it.each([1, 2, 1000])('%s 허용', (v) =>
    expect(() => assertCoinAmount(v)).not.toThrow(),
  );
});

describe('Idempotency 유틸', () => {
  it('requestHash: 키 순서와 무관, 내용이 다르면 달라짐', () => {
    const a = requestHash({
      operation: 'booking.cancel',
      bookingId: 7,
      body: { reason: 'x', extra: 1 },
    });
    const b = requestHash({
      operation: 'booking.cancel',
      bookingId: 7,
      body: { extra: 1, reason: 'x' },
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(
      requestHash({
        operation: 'booking.cancel',
        bookingId: 7,
        body: { reason: 'y', extra: 1 },
      }),
    ).not.toBe(a);
    expect(
      requestHash({
        operation: 'booking.cancel',
        bookingId: 8,
        body: { reason: 'x', extra: 1 },
      }),
    ).not.toBe(a);
    expect(
      requestHash({ operation: 'booking.confirm', bookingId: 7 }),
    ).not.toBe(requestHash({ operation: 'booking.complete', bookingId: 7 }));
  });

  it('parseIdempotencyKey: 없으면 undefined, 형식이 틀리면 400', () => {
    expect(parseIdempotencyKey(undefined)).toBeUndefined();
    expect(parseIdempotencyKey('0b3f2c1e-aaaa-4bbb-8ccc-1234567890ab')).toBe(
      '0b3f2c1e-aaaa-4bbb-8ccc-1234567890ab',
    );
    expect(parseIdempotencyKey(['abcdefgh', 'zzz'])).toBe('abcdefgh');
    for (const bad of [
      'short',
      'a'.repeat(65),
      'has space!',
      '키키키키키키키키',
    ]) {
      expect(
        codeOf(
          (() => {
            try {
              parseIdempotencyKey(bad);
            } catch (e) {
              return e;
            }
          })(),
        ),
      ).toBe('IDEMPOTENCY_KEY_INVALID');
    }
  });

  it('isIdempotencyUniqueViolation: 멱등성 기록 UNIQUE 만 인정 (원장 키 UNIQUE 는 아님)', () => {
    expect(
      isIdempotencyUniqueViolation(
        known('P2002', {
          target:
            'tbl_idempotency_record_memberId_operation_idempotencyKey_key',
        }),
      ),
    ).toBe(true);
    expect(
      isIdempotencyUniqueViolation(
        known('P2002', { target: ['memberId', 'operation', 'idempotencyKey'] }),
      ),
    ).toBe(true);
    expect(
      isIdempotencyUniqueViolation(
        known('P2002', { target: ['idempotencyKey'] }),
      ),
    ).toBe(false);
    expect(
      isIdempotencyUniqueViolation(
        known('P2002', { target: 'tbl_coin_ledger_idempotencyKey_key' }),
      ),
    ).toBe(false);
    expect(isIdempotencyUniqueViolation(known('P2025'))).toBe(false);
  });
});

describe('IdempotencyService.begin', () => {
  const ctx = {
    memberId: 20,
    operation: 'booking.confirm' as const,
    key: 'abcdefgh12',
    bookingId: 7,
  };
  const make = (found: unknown) => {
    const tx = {
      idempotencyRecord: {
        findUnique: vi.fn().mockResolvedValue(found),
        create: vi.fn().mockResolvedValue({ id: 55 }),
      },
    };
    return { tx, service: new IdempotencyService({} as never) };
  };

  it('처음 보는 키 → PROCESSING 기록 생성', async () => {
    const { tx, service } = make(null);
    expect(await service.begin(tx as never, ctx)).toEqual({ recordId: 55 });
    expect(tx.idempotencyRecord.create.mock.calls[0][0].data).toMatchObject({
      memberId: 20,
      operation: 'booking.confirm',
      idempotencyKey: 'abcdefgh12',
      bookingId: 7,
    });
  });

  it('같은 키·같은 내용 → 저장된 결과 재사용', async () => {
    const { tx, service } = make({
      requestHash: requestHash(ctx),
      status: 'COMPLETED',
      result: { locked: 2 },
      transactionId: 't1',
    });
    expect(await service.begin(tx as never, ctx)).toEqual({
      replay: { result: { locked: 2 }, transactionId: 't1' },
    });
    expect(tx.idempotencyRecord.create).not.toHaveBeenCalled();
  });

  it('같은 키·다른 내용 → IDEMPOTENCY_CONFLICT', async () => {
    const { tx, service } = make({
      requestHash: 'f'.repeat(64),
      status: 'COMPLETED',
      result: {},
      transactionId: 't1',
    });
    await expect(service.begin(tx as never, ctx)).rejects.toSatisfy(
      (e) => codeOf(e) === 'IDEMPOTENCY_CONFLICT',
    );
  });
});

describe('재시도 판정', () => {
  it('retryKind: P2034·1213·1205 만 재시도 대상', () => {
    expect(retryKind(known('P2034'))).toBe('writeConflict');
    expect(
      retryKind(
        new Error('Code: 1213. Deadlock found when trying to get lock'),
      ),
    ).toBe('deadlock');
    expect(retryKind(new Error('Code: 1205. Lock wait timeout exceeded'))).toBe(
      'lockWait',
    );
    expect(retryKind(known('P2002'))).toBeNull();
    expect(
      retryKind(new PaymentException('INSUFFICIENT_BALANCE', 'x')),
    ).toBeNull();
  });

  it('isConnectionError: 연결 오류는 재시도하지 않고 503 대상', () => {
    expect(isConnectionError(known('P1001'))).toBe(true);
    expect(isConnectionError(known('P2024'))).toBe(true);
    expect(isConnectionError(known('P2002'))).toBe(false);
  });

  it('backoffMs: 지수 증가 + 0~base 무작위', () => {
    for (let i = 0; i < 20; i++) {
      const d1 = backoffMs(1, 30);
      const d3 = backoffMs(3, 30);
      expect(d1).toBeGreaterThanOrEqual(30);
      expect(d1).toBeLessThan(60);
      expect(d3).toBeGreaterThanOrEqual(120);
      expect(d3).toBeLessThan(150);
    }
  });
});

describe('PaymentTransaction.run (분기만 — 실제 DB 동작은 E2E)', () => {
  const ctx = {
    memberId: 20,
    operation: 'booking.confirm' as const,
    bookingId: 7,
  };
  const make = () => {
    const prisma = { $transaction: vi.fn() };
    const idempotency = {
      begin: vi.fn(),
      complete: vi.fn(),
      findCommitted: vi.fn(),
    };
    const outbox = { kick: vi.fn() };
    const metrics = new PaymentMetrics();
    const run = new PaymentTransaction(
      prisma as never,
      idempotency as never,
      outbox as never,
      metrics,
    );
    return { prisma, idempotency, outbox, metrics, run };
  };

  it('성공 → transactionId 부여, 커밋 후 kick', async () => {
    const { prisma, outbox, run } = make();
    prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
      fn({}),
    );
    const out = await run.run(ctx, async (_tx, id) => ({ id }));
    expect(out.replayed).toBe(false);
    expect(out.transactionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(out.result).toEqual({ id: out.transactionId });
    expect(outbox.kick).toHaveBeenCalledTimes(1);
  });

  it('교착 상태는 최대 3회 실행 후 TRANSACTION_CONFLICT (kick 없음)', async () => {
    const { prisma, outbox, run, metrics } = make();
    prisma.$transaction.mockRejectedValue(
      new Error('Code: 1213. Deadlock found'),
    );
    await expect(run.run(ctx, async () => ({}))).rejects.toSatisfy(
      (e) => codeOf(e) === 'TRANSACTION_CONFLICT',
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
    expect(outbox.kick).not.toHaveBeenCalled();
    expect(metrics.snapshot().counters).toMatchObject({
      txRetries: 2,
      deadlocks: 2,
    });
  });

  it('교착 1회 후 성공 → 결과 반환', async () => {
    const { prisma, run } = make();
    prisma.$transaction
      .mockRejectedValueOnce(new Error('Code: 1213. Deadlock found'))
      .mockImplementation((fn: (tx: unknown) => unknown) => fn({}));
    const out = await run.run(ctx, async () => ({ ok: true }));
    expect(out.result).toEqual({ ok: true });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('업무 오류(잔액 부족)는 재시도하지 않고 그대로', async () => {
    const { prisma, run } = make();
    prisma.$transaction.mockRejectedValue(
      new PaymentException('INSUFFICIENT_BALANCE', 'x'),
    );
    await expect(run.run(ctx, async () => ({}))).rejects.toSatisfy(
      (e) => codeOf(e) === 'INSUFFICIENT_BALANCE',
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('원장·잠금 UNIQUE 충돌 → TRANSACTION_CONFLICT, 연결 오류 → DATABASE_ERROR (재시도 없음)', async () => {
    const a = make();
    a.prisma.$transaction.mockRejectedValue(
      known('P2002', { target: 'tbl_coin_ledger_idempotencyKey_key' }),
    );
    await expect(a.run.run(ctx, async () => ({}))).rejects.toSatisfy(
      (e) => codeOf(e) === 'TRANSACTION_CONFLICT',
    );
    const b = make();
    b.prisma.$transaction.mockRejectedValue(known('P1001'));
    await expect(b.run.run(ctx, async () => ({}))).rejects.toSatisfy(
      (e) => codeOf(e) === 'DATABASE_ERROR',
    );
    expect(b.prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('같은 키 동시 요청: 멱등성 UNIQUE 충돌 → 먼저 커밋된 결과를 replayed 로 반환', async () => {
    const { prisma, idempotency, outbox, run } = make();
    prisma.$transaction.mockRejectedValue(
      known('P2002', {
        target: 'tbl_idempotency_record_memberId_operation_idempotencyKey_key',
      }),
    );
    idempotency.findCommitted.mockResolvedValue({
      result: { locked: 2 },
      transactionId: 't-first',
    });
    const out = await run.run(
      { ...ctx, idempotencyKey: 'abcdefgh12' },
      async () => ({ locked: 2 }),
    );
    expect(out).toEqual({
      result: { locked: 2 },
      replayed: true,
      transactionId: 't-first',
    });
    expect(outbox.kick).not.toHaveBeenCalled();
  });

  it('저장된 결과가 있으면 fn 을 실행하지 않고 재응답', async () => {
    const { prisma, idempotency, run } = make();
    prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
      fn({}),
    );
    idempotency.begin.mockResolvedValue({
      replay: { result: { locked: 2 }, transactionId: 't0' },
    });
    const fn = vi.fn();
    const out = await run.run({ ...ctx, idempotencyKey: 'abcdefgh12' }, fn);
    expect(fn).not.toHaveBeenCalled();
    expect(out).toEqual({
      result: { locked: 2 },
      replayed: true,
      transactionId: 't0',
    });
    expect(idempotency.complete).not.toHaveBeenCalled();
  });
});

describe('OutboxService.add', () => {
  it('트랜잭션 안에 eventId·version·status 를 담아 기록', async () => {
    const tx = { outboxEvent: { create: vi.fn() } };
    const svc = new OutboxService(
      {} as never,
      { emit: vi.fn() } as never,
      new PaymentMetrics(),
    );
    const eventId = await svc.add(tx as never, {
      eventType: 'trade.confirmed',
      bookingId: 7,
      version: 101,
      memberIds: [20, 10],
      actorId: 20,
      status: 'CONFIRMED',
    });
    const data = tx.outboxEvent.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      eventId,
      eventType: 'trade.confirmed',
      aggregateType: 'booking',
      aggregateId: 7,
      aggregateVersion: 101,
    });
    expect(data.payload).toMatchObject({
      bookingId: 7,
      memberIds: [20, 10],
      eventId,
      version: 101,
      status: 'CONFIRMED',
    });
  });
});
