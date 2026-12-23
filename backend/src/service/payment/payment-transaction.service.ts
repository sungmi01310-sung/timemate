import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  IdempotencyService,
  isIdempotencyUniqueViolation,
  type IdempotencyContext,
} from './idempotency.service.js';
import { OutboxService } from './outbox.service.js';
import { PaymentMetrics } from './payment-metrics.service.js';
import { PaymentException } from '../../common/exception/payment.exception.js';
import {
  TX_RETRY,
  type PaymentOperation,
} from '../../config/payment.constants.js';
import { describeError } from '../../common/util/error-log.util.js';

type Tx = Prisma.TransactionClient;

export type RetryKind = 'deadlock' | 'lockWait' | 'writeConflict';

/** 다시 실행해도 안전한 DB 오류 — MySQL 이 트랜잭션 전체를 롤백한 경우만 */
export function retryKind(e: unknown): RetryKind | null {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034')
    return 'writeConflict';
  const msg = e instanceof Error ? e.message : '';
  if (/\b1213\b|deadlock/i.test(msg)) return 'deadlock';
  if (/\b1205\b|lock wait timeout/i.test(msg)) return 'lockWait';
  return null;
}

/** 연결이 끊긴 오류 — 커밋 여부를 알 수 없으므로 재시도하지 않고 503 (클라이언트가 같은 키로 다시 보내면 결과 확인) */
export function isConnectionError(e: unknown) {
  if (e instanceof Prisma.PrismaClientInitializationError) return true;
  if (
    e instanceof Prisma.PrismaClientKnownRequestError &&
    ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(e.code)
  )
    return true;
  if (e instanceof Prisma.PrismaClientUnknownRequestError)
    return /connection|closed|ECONNRESET|socket/i.test(e.message);
  return false;
}

export function backoffMs(attempt: number, base = TX_RETRY.baseDelayMs) {
  return base * 2 ** (attempt - 1) + Math.floor(Math.random() * base);
}

export interface PaymentRun<T> {
  result: T;
  replayed: boolean;
  transactionId: string | null;
}

export interface PaymentContext {
  memberId: number;
  operation: PaymentOperation;
  bookingId: number;
  idempotencyKey?: string;
  body?: Record<string, unknown>;
}

/**
 * 결제 트랜잭션 실행기 (STEP 15)
 *
 * - Interactive Transaction (READ COMMITTED, 10초) — 안의 모든 조회·변경은 같은 tx 를 쓴다.
 *   잠금 순서: 예약 행 → 지갑 행(memberId 오름차순). 잔액은 조건부 UPDATE 로만 바꾼다 (WalletService).
 * - 교착·잠금 대기 초과·쓰기 충돌은 전체를 처음부터 다시 실행 (최대 3회, 지수 대기 + 무작위)
 * - Idempotency-Key 가 있으면 기록을 같은 트랜잭션에 저장 → 같은 키 재전송은 저장된 결과 반환
 * - 트랜잭션 안에서 소켓 전송·외부 호출을 하지 않는다. 이벤트는 Outbox 에 기록하고 커밋 후 kick()
 * - 로그에는 작업·예약 id·회원 id·transactionId·소요 시간만 남긴다 (Correlation)
 */
@Injectable()
export class PaymentTransaction {
  private readonly logger = new Logger('Payment');

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxService,
    private readonly metrics: PaymentMetrics,
  ) {}

  async run<T extends Prisma.InputJsonValue>(
    ctx: PaymentContext,
    fn: (tx: Tx, transactionId: string) => Promise<T>,
  ): Promise<PaymentRun<T>> {
    const started = performance.now();
    this.metrics.inc('requests');
    const idem: IdempotencyContext | null = ctx.idempotencyKey
      ? {
          memberId: ctx.memberId,
          operation: ctx.operation,
          key: ctx.idempotencyKey,
          bookingId: ctx.bookingId,
          body: ctx.body,
        }
      : null;

    for (let attempt = 1; ; attempt++) {
      try {
        const out = await this.prisma.$transaction(
          async (tx): Promise<PaymentRun<T>> => {
            let recordId: number | null = null;
            if (idem) {
              const begun = await this.idempotency.begin(tx, idem);
              if ('replay' in begun)
                return {
                  result: begun.replay.result as T,
                  replayed: true,
                  transactionId: begun.replay.transactionId,
                };
              recordId = begun.recordId;
            }
            const transactionId = randomUUID();
            const result = await fn(tx, transactionId);
            if (recordId !== null)
              await this.idempotency.complete(
                tx,
                recordId,
                result,
                transactionId,
              );
            return { result, replayed: false, transactionId };
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            timeout: TX_RETRY.timeoutMs,
          },
        );
        this.finish(
          ctx,
          out.replayed ? 'replayed' : 'ok',
          started,
          out.transactionId,
        );
        if (!out.replayed) this.outbox.kick();
        return out;
      } catch (e) {
        // 같은 키의 요청이 동시에 들어와 먼저 커밋된 쪽이 있다 → 그 결과
        if (idem && isIdempotencyUniqueViolation(e)) {
          const committed = await this.idempotency.findCommitted(idem);
          if (committed) {
            this.finish(ctx, 'replayed', started, committed.transactionId);
            return {
              result: committed.result as T,
              replayed: true,
              transactionId: committed.transactionId,
            };
          }
        }
        const kind = retryKind(e);
        if (kind && attempt < TX_RETRY.maxAttempts) {
          this.metrics.inc('txRetries');
          this.metrics.inc(
            kind === 'deadlock'
              ? 'deadlocks'
              : kind === 'lockWait'
                ? 'lockWaitTimeouts'
                : 'writeConflicts',
          );
          await new Promise((r) => setTimeout(r, backoffMs(attempt)));
          continue;
        }
        throw this.fail(ctx, e, kind, started);
      }
    }
  }

  private finish(
    ctx: PaymentContext,
    outcome: 'ok' | 'replayed',
    started: number,
    transactionId: string | null,
  ) {
    const ms = performance.now() - started;
    this.metrics.inc('succeeded');
    if (outcome === 'replayed') this.metrics.inc('idempotentReplays');
    this.metrics.recordLatency(ctx.operation, ms);
    this.logger.log(
      `${ctx.operation} booking=${ctx.bookingId} member=${ctx.memberId} tx=${transactionId ?? '-'} ${outcome} ${ms.toFixed(0)}ms`,
    );
  }

  private fail(
    ctx: PaymentContext,
    e: unknown,
    kind: RetryKind | null,
    started: number,
  ): unknown {
    const ms = performance.now() - started;
    this.metrics.inc('failed');
    this.metrics.recordLatency(ctx.operation, ms);
    let out: unknown = e;
    if (e instanceof PaymentException) {
      if (e.code === 'INSUFFICIENT_BALANCE')
        this.metrics.inc('insufficientBalance');
      if (e.code === 'IDEMPOTENCY_CONFLICT')
        this.metrics.inc('idempotencyConflicts');
      if (
        ['COIN_ALREADY_LOCKED', 'ALREADY_SETTLED', 'ALREADY_REFUNDED'].includes(
          e.code,
        )
      )
        this.metrics.inc('duplicateBlocked');
      if (e.code === 'TRANSACTION_CONFLICT')
        this.metrics.inc('transactionConflicts');
    } else if (kind) {
      this.metrics.inc('transactionConflicts');
      out = new PaymentException(
        'TRANSACTION_CONFLICT',
        '요청이 몰려 처리하지 못했어요. 잠시 후 다시 시도해 주세요.',
      );
    } else if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === 'P2002'
    ) {
      // 거래당 잠금·정산·원장 키 UNIQUE = 다른 요청이 이미 같은 작업을 끝냄
      this.metrics.inc('duplicateBlocked');
      out = new PaymentException(
        'TRANSACTION_CONFLICT',
        '이미 처리된 거래 요청이에요. 새로고침 후 다시 확인해 주세요.',
      );
    } else if (isConnectionError(e)) {
      out = new PaymentException(
        'DATABASE_ERROR',
        '처리 결과를 확인하지 못했어요. 잠시 후 거래 상태를 다시 확인해 주세요.',
      );
    }
    const code = out instanceof PaymentException ? out.code : 'INTERNAL';
    const line = `${ctx.operation} booking=${ctx.bookingId} member=${ctx.memberId} failed code=${code} ${ms.toFixed(0)}ms`;
    if (code === 'INTERNAL' || code === 'DATABASE_ERROR')
      this.logger.error(`${line}: ${describeError(e)}`);
    else this.logger.log(line);
    return out;
  }
}
