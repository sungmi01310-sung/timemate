import { Injectable } from '@nestjs/common';
import { IdempotencyStatus, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { PaymentException } from '../../common/exception/payment.exception.js';
import {
  IDEMPOTENCY_KEY_REGEX,
  type PaymentOperation,
} from '../../config/payment.constants.js';

type Tx = Prisma.TransactionClient;

export interface IdempotencyContext {
  memberId: number;
  operation: PaymentOperation;
  key: string;
  bookingId: number;
  /** 요청 본문 중 결과에 영향을 주는 값 (예: 취소 사유) */
  body?: Record<string, unknown>;
}

export interface StoredResult {
  result: Prisma.JsonValue;
  transactionId: string | null;
}

/** 키 정렬 후 직렬화 → 같은 내용이면 같은 해시 */
function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(',')}}`;
}

export function requestHash(
  ctx: Pick<IdempotencyContext, 'operation' | 'bookingId' | 'body'>,
) {
  return createHash('sha256')
    .update(
      canonical({
        op: ctx.operation,
        bookingId: ctx.bookingId,
        body: ctx.body ?? {},
      }),
    )
    .digest('hex');
}

/** 헤더 값 검증 — 없으면 undefined (멱등성 기록 없이 상태 전환 규칙만으로 처리), 형식이 틀리면 400 */
export function parseIdempotencyKey(
  raw: string | string[] | undefined,
): string | undefined {
  if (raw === undefined) return undefined;
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (!IDEMPOTENCY_KEY_REGEX.test(v)) {
    throw new PaymentException(
      'IDEMPOTENCY_KEY_INVALID',
      'Idempotency-Key 는 영문·숫자·-·_ 8~64자여야 해요.',
    );
  }
  return v;
}

export function isIdempotencyUniqueViolation(e: unknown) {
  if (
    !(e instanceof Prisma.PrismaClientKnownRequestError) ||
    e.code !== 'P2002'
  )
    return false;
  const target = e.meta?.target;
  // MySQL 은 인덱스 이름(tbl_idempotency_record_memberId_operation_idempotencyKey_key), 일부 드라이버는 컬럼 배열을 준다.
  // 원장(tbl_coin_ledger_idempotencyKey_key) 충돌과 구분해야 한다 — 그쪽은 이미 처리된 코인 이동이다.
  if (Array.isArray(target))
    return target.includes('operation') && target.includes('idempotencyKey');
  const text = typeof target === 'string' ? target : '';
  return (
    text.includes('idempotency_record') ||
    text.includes('memberId_operation_idempotencyKey')
  );
}

/**
 * 결제 API 멱등성 (STEP 15)
 *
 * - 기록은 결제 변경과 "같은 트랜잭션"에서 PROCESSING 으로 넣고, 끝에서 COMPLETED + 결과로 바꾼다.
 *   → 커밋되면 결과와 기록이 함께 남고, 롤백되면 둘 다 없다 (실패한 요청은 같은 키로 다시 시도 가능).
 * - 같은 키 요청이 동시에 오면: 두 번째 INSERT 는 UNIQUE 인덱스에서 첫 트랜잭션이 끝날 때까지 기다리고,
 *   첫 요청이 커밋되면 P2002 → 호출자가 트랜잭션 밖에서 저장된 결과를 읽어 그대로 돌려준다.
 * - Redis TTL 이 아니라 MySQL UNIQUE 제약이 기준이다.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  private compare(
    found: {
      requestHash: string;
      status: IdempotencyStatus;
      result: Prisma.JsonValue;
      transactionId: string | null;
    },
    hash: string,
  ): StoredResult {
    if (found.requestHash !== hash) {
      throw new PaymentException(
        'IDEMPOTENCY_CONFLICT',
        '같은 요청 키로 다른 내용의 요청이 들어왔어요. 새로고침 후 다시 시도해 주세요.',
      );
    }
    return { result: found.result, transactionId: found.transactionId };
  }

  /** 트랜잭션 시작 시: 이미 처리된 요청이면 저장된 결과, 아니면 PROCESSING 기록을 만들고 id 반환 */
  async begin(
    tx: Tx,
    ctx: IdempotencyContext,
  ): Promise<{ replay: StoredResult } | { recordId: number }> {
    const hash = requestHash(ctx);
    const where = {
      memberId_operation_idempotencyKey: {
        memberId: ctx.memberId,
        operation: ctx.operation,
        idempotencyKey: ctx.key,
      },
    };
    const found = await tx.idempotencyRecord.findUnique({ where });
    if (found) return { replay: this.compare(found, hash) };
    const created = await tx.idempotencyRecord.create({
      data: {
        memberId: ctx.memberId,
        operation: ctx.operation,
        idempotencyKey: ctx.key,
        requestHash: hash,
        bookingId: ctx.bookingId,
      },
      select: { id: true },
    });
    return { recordId: created.id };
  }

  async complete(
    tx: Tx,
    recordId: number,
    result: Prisma.InputJsonValue,
    transactionId: string,
  ) {
    await tx.idempotencyRecord.update({
      where: { id: recordId },
      data: {
        status: IdempotencyStatus.COMPLETED,
        result,
        transactionId,
        completedAt: new Date(),
      },
    });
  }

  /** 동시 요청이 UNIQUE 충돌로 끝났을 때 (트랜잭션 밖) — 먼저 커밋된 결과 */
  async findCommitted(ctx: IdempotencyContext): Promise<StoredResult | null> {
    const found = await this.prisma.idempotencyRecord.findUnique({
      where: {
        memberId_operation_idempotencyKey: {
          memberId: ctx.memberId,
          operation: ctx.operation,
          idempotencyKey: ctx.key,
        },
      },
    });
    return found ? this.compare(found, requestHash(ctx)) : null;
  }
}
