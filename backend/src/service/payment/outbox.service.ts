import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { OutboxStatus, Prisma } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  TradeEvents,
  type TradeEventName,
  type TradeEventPayload,
} from '../booking/trade.events.js';
import { PaymentMetrics } from './payment-metrics.service.js';
import { OUTBOX } from '../../config/payment.constants.js';
import { describeError } from '../../common/util/error-log.util.js';

type Tx = Prisma.TransactionClient;
type OutboxRow = {
  id: number;
  eventId: string;
  eventType: string;
  payload: Prisma.JsonValue;
  attempts: number;
  createdAt: Date;
};

export interface OutboxInput {
  eventType: TradeEventName;
  bookingId: number;
  /** 거래별 증가 버전 — 상태 이력 id */
  version: number;
  memberIds: number[];
  actorId?: number;
  status?: string;
}

/**
 * Transactional Outbox (STEP 15)
 *
 * 1. 거래·코인 변경 트랜잭션 안에서 add() → 같은 커밋에 이벤트가 저장된다 (롤백되면 이벤트도 없음)
 * 2. 커밋 후 kick() → 이 서버가 바로 발행 시도 (지연 최소화)
 * 3. 1초마다 폴링 → 놓친 이벤트(다른 서버가 커밋 직후 죽은 경우 등)도 발행
 *
 * 여러 서버가 동시에 돌아도 같은 행을 함께 가져가지 않도록 SELECT … FOR UPDATE SKIP LOCKED 로 "가져가기(claim)"를 한다.
 * 발행 후 PUBLISHED 기록 전에 서버가 죽으면 claimedUntil 이 지난 뒤 다시 발행된다 → 최소 1회 전달(at-least-once).
 * 구독자는 eventId·version, 알림은 history 키, 화면은 REST 재조회로 중복을 견딘다. 이벤트 발행은 코인을 바꾸지 않는다.
 */
@Injectable()
export class OutboxService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Outbox');
  private readonly workerId = `${process.pid}-${randomBytes(3).toString('hex')}`;
  private timer: ReturnType<typeof setInterval> | null = null;
  private draining = false;
  private again = false;
  readonly enabled = process.env.OUTBOX_WORKER_ENABLED !== 'false';

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TradeEvents,
    private readonly metrics: PaymentMetrics,
  ) {}

  onApplicationBootstrap() {
    if (!this.enabled) {
      this.logger.warn(
        'Outbox 워커 꺼짐 (OUTBOX_WORKER_ENABLED=false) — 이벤트는 저장만 되고 다른 서버가 발행한다',
      );
      return;
    }
    this.timer = setInterval(() => this.kick(), OUTBOX.pollMs);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** 트랜잭션 안에서 호출 — 이벤트 행 추가 */
  async add(tx: Tx, e: OutboxInput) {
    const eventId = randomUUID();
    const now = new Date();
    const payload: TradeEventPayload = {
      bookingId: e.bookingId,
      memberIds: e.memberIds,
      actorId: e.actorId,
      eventId,
      version: e.version,
      status: e.status,
      occurredAt: now.toISOString(),
    };
    await tx.outboxEvent.create({
      data: {
        eventId,
        eventType: e.eventType,
        aggregateType: 'booking',
        aggregateId: e.bookingId,
        aggregateVersion: e.version,
        payload: payload as unknown as Prisma.InputJsonValue,
        availableAt: now,
        createdAt: now,
      },
    });
    this.metrics.inc('outboxRecorded');
    return eventId;
  }

  /** 커밋 후 바로 발행 시도 (이미 도는 중이면 끝난 뒤 한 번 더) */
  kick() {
    if (!this.enabled) return;
    if (this.draining) {
      this.again = true;
      return;
    }
    this.draining = true;
    void this.drain().finally(() => {
      this.draining = false;
      if (this.again) {
        this.again = false;
        this.kick();
      }
    });
  }

  private async drain() {
    try {
      for (let round = 0; round < 20; round++) {
        const claimed = await this.claim();
        if (!claimed.length) return;
        await this.dispatchBatch(claimed);
        if (claimed.length < OUTBOX.batchSize) return;
      }
    } catch (e) {
      this.logger.warn(
        `Outbox 처리 중단 (다음 주기에 다시 시도): ${describeError(e)}`,
      );
    }
  }

  /** 발행할 행을 가져간다 — 다른 서버가 잡고 있는 행은 건너뛴다 (SKIP LOCKED). 메일 대기열 행(aggregateType=mail)은 MailQueue 가 처리 (STEP 16) */
  private async claim() {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: number }[]>`
        SELECT id FROM tbl_outbox_event
        WHERE aggregateType <> 'mail'
          AND ((status = 'PENDING' AND availableAt <= ${now})
           OR (status = 'PROCESSING' AND claimedUntil < ${now}))
        ORDER BY id
        LIMIT ${OUTBOX.batchSize}
        FOR UPDATE SKIP LOCKED`;
      if (!rows.length) return [];
      const ids = rows.map((r) => r.id);
      const reclaimed = await tx.outboxEvent.count({
        where: { id: { in: ids }, status: OutboxStatus.PROCESSING },
      });
      if (reclaimed) this.metrics.inc('outboxReclaimed', reclaimed);
      await tx.outboxEvent.updateMany({
        where: { id: { in: ids } },
        data: {
          status: OutboxStatus.PROCESSING,
          claimedBy: this.workerId,
          claimedUntil: new Date(now.getTime() + OUTBOX.claimMs),
          attempts: { increment: 1 },
        },
      });
      return tx.outboxEvent.findMany({
        where: { id: { in: ids } },
        orderBy: { id: 'asc' },
      });
    });
  }

  /**
   * 가져간 행을 id 순서대로 발행하고, 성공한 행은 한 번의 UPDATE 로 PUBLISHED 기록 (행마다 UPDATE 하면 몰릴 때 지연이 커진다)
   * 발행 후 기록 전에 서버가 죽으면 claimedUntil 이 지나 다시 발행된다 (최소 1회 전달)
   */
  private async dispatchBatch(rows: OutboxRow[]) {
    const published: OutboxRow[] = [];
    for (const row of rows) {
      if (await this.dispatch(row)) published.push(row);
    }
    if (!published.length) return;
    const publishedAt = new Date();
    // 내가 잡은 행일 때만 완료 기록 (그 사이 다른 서버가 다시 가져갔으면 그쪽이 기록)
    await this.prisma.outboxEvent.updateMany({
      where: {
        id: { in: published.map((r) => r.id) },
        status: OutboxStatus.PROCESSING,
        claimedBy: this.workerId,
      },
      data: {
        status: OutboxStatus.PUBLISHED,
        publishedAt,
        claimedUntil: null,
        lastError: null,
      },
    });
    this.metrics.inc('outboxPublished', published.length);
    for (const row of published)
      this.metrics.recordOutboxLag(
        publishedAt.getTime() - row.createdAt.getTime(),
      );
  }

  /** 한 건 발행 — 성공하면 true, 실패하면 재시도 대기(PENDING) 또는 FAILED 로 기록하고 false */
  private async dispatch(row: OutboxRow): Promise<boolean> {
    try {
      this.events.emit(
        row.eventType as TradeEventName,
        row.payload as unknown as TradeEventPayload,
      );
      return true;
    } catch (e) {
      const failed = row.attempts >= OUTBOX.maxAttempts;
      const delay = Math.min(2 ** row.attempts * 1000, OUTBOX.maxBackoffMs);
      this.metrics.inc(failed ? 'outboxFailed' : 'outboxRetried');
      this.logger.warn(
        `이벤트 발행 실패 event=${row.eventId} attempt=${row.attempts}${failed ? ' → FAILED' : ''}: ${describeError(e)}`,
      );
      await this.prisma.outboxEvent
        .updateMany({
          where: { id: row.id, claimedBy: this.workerId },
          data: {
            status: failed ? OutboxStatus.FAILED : OutboxStatus.PENDING,
            availableAt: new Date(Date.now() + delay),
            claimedUntil: null,
            lastError: describeError(e).slice(0, 200),
          },
        })
        .catch(() => undefined);
      return false;
    }
  }

  /** 발행 대기·실패 현황 (지표용) */
  async backlog() {
    const rows = await this.prisma.outboxEvent.groupBy({
      by: ['status'],
      _count: { _all: true },
      where: { status: { not: OutboxStatus.PUBLISHED } },
    });
    return Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
  }
}
