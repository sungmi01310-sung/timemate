import { createHash, randomBytes } from 'node:crypto';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MemberStatus, OutboxStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from './mail.service.js';
import {
  MailTemplates,
  type MailTemplate,
  type TradeMailData,
} from './mail-templates.js';
import { displayNickname } from '../../common/util/display-name.util.js';
import { describeError } from '../../common/util/error-log.util.js';

/** 대기열 행 — tbl_outbox_event 를 aggregateType='mail' 로 함께 쓴다 (새 테이블 없음) */
export const MAIL_AGGREGATE = 'mail';

export type TradeMailTemplate = Extract<
  MailTemplate,
  | 'BOOKING_REQUESTED'
  | 'BOOKING_CONFIRMED'
  | 'BOOKING_CANCELLED'
  | 'TRADE_COMPLETED'
  | 'SETTLEMENT_COMPLETED'
>;

interface MailJob {
  template: TradeMailTemplate;
  bookingId: number;
  memberId: number;
  /** 원인 이벤트 (중복 제거 키의 재료) */
  sourceEventId: string;
}

const POLL_MS = 3000;
const BATCH = 10;
const CLAIM_MS = 60_000;
const MAX_ATTEMPTS = 5;

/** 같은 원인 이벤트·수신자·템플릿이면 같은 ID → tbl_outbox_event.eventId UNIQUE 가 중복 등록을 막는다 (Redis TTL 이 아니라 DB 제약) */
export function mailEventId(
  sourceEventId: string,
  memberId: number,
  template: string,
) {
  const h = createHash('sha256')
    .update(`mail:${sourceEventId}:${memberId}:${template}`)
    .digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * 거래 안내 메일 대기열 (STEP 16)
 *
 * 1. 거래 이벤트(Outbox 로 커밋 후 발행) → enqueue: 수신자별로 한 행. 같은 이벤트가 두 번 와도 eventId UNIQUE 로 한 번만 등록
 * 2. 워커(3초 주기, SELECT … FOR UPDATE SKIP LOCKED)가 가져가 발송 — 서버 여러 대여도 한 행은 한 서버만
 * 3. 결과
 *    - 성공 → PUBLISHED
 *    - 일시 오류(요청이 처리 안 된 것이 확실) → 지수 대기 후 재시도, 최대 5회 → FAILED
 *    - 응답 유실(이미 발송됐을 수 있음)·영구 오류 → FAILED (자동 재발송 X — 중복 메일 방지)
 *    - 발송 도중 서버가 죽어 가져간 채 멈춘 행 → 재발송하지 않고 FAILED(INTERRUPTED) 로 남긴다 (최대 1회 발송)
 *    - 인증된 이메일 없음·알림 끔·탈퇴 → 보내지 않고 PUBLISHED(lastError=SKIPPED_…)
 * 메일 실패는 거래·정산에 영향을 주지 않는다 (이미 커밋된 뒤의 별도 작업).
 */
@Injectable()
export class MailQueue implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('MailQueue');
  private readonly workerId = `${process.pid}-${randomBytes(3).toString('hex')}`;
  private readonly webOrigin: string;
  private timer: ReturnType<typeof setInterval> | null = null;
  private draining = false;
  readonly enabled = process.env.MAIL_WORKER_ENABLED !== 'false';

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    this.webOrigin = config
      .get<string>('WEB_ORIGIN', 'http://localhost:3100')
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');
  }

  onApplicationBootstrap() {
    if (!this.enabled) return;
    this.timer = setInterval(() => void this.drain(), POLL_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** 등록 — 이미 같은 행이 있으면 아무것도 하지 않는다 */
  async enqueue(job: MailJob) {
    const eventId = mailEventId(job.sourceEventId, job.memberId, job.template);
    try {
      await this.prisma.outboxEvent.create({
        data: {
          eventId,
          eventType: `mail.${job.template}`,
          aggregateType: MAIL_AGGREGATE,
          aggregateId: job.bookingId,
          aggregateVersion: job.memberId,
          payload: job as unknown as Prisma.InputJsonValue,
        },
      });
      return true;
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        return false; // 중복 이벤트
      throw e;
    }
  }

  async drain() {
    if (!this.enabled || this.draining) return;
    this.draining = true;
    try {
      for (let round = 0; round < 10; round++) {
        const rows = await this.claim();
        if (!rows.length) return;
        for (const row of rows) await this.process(row);
        if (rows.length < BATCH) return;
      }
    } catch (e) {
      this.logger.warn(
        `메일 대기열 처리 중단 (다음 주기에 다시): ${describeError(e).split('\n')[0]}`,
      );
    } finally {
      this.draining = false;
    }
  }

  private async claim() {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: number; status: string }[]>`
        SELECT id, status FROM tbl_outbox_event
        WHERE aggregateType = ${MAIL_AGGREGATE}
          AND ((status = 'PENDING' AND availableAt <= ${now}) OR (status = 'PROCESSING' AND claimedUntil < ${now}))
        ORDER BY id
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED`;
      if (!rows.length) return [];
      // 발송 도중 멈춘 행 — 이미 보냈을 수 있으므로 다시 보내지 않는다
      const interrupted = rows
        .filter((r) => r.status === 'PROCESSING')
        .map((r) => r.id);
      if (interrupted.length) {
        await tx.outboxEvent.updateMany({
          where: { id: { in: interrupted } },
          data: {
            status: OutboxStatus.FAILED,
            claimedUntil: null,
            lastError: 'INTERRUPTED (재발송 안 함)',
          },
        });
        this.logger.warn(
          `발송 도중 중단된 메일 ${interrupted.length}건 — 중복 방지를 위해 재발송하지 않음`,
        );
      }
      const ids = rows.filter((r) => r.status === 'PENDING').map((r) => r.id);
      if (!ids.length) return [];
      await tx.outboxEvent.updateMany({
        where: { id: { in: ids } },
        data: {
          status: OutboxStatus.PROCESSING,
          claimedBy: this.workerId,
          claimedUntil: new Date(now.getTime() + CLAIM_MS),
          attempts: { increment: 1 },
        },
      });
      return tx.outboxEvent.findMany({
        where: { id: { in: ids } },
        orderBy: { id: 'asc' },
      });
    });
  }

  private async process(row: {
    id: number;
    payload: Prisma.JsonValue;
    attempts: number;
  }) {
    const job = row.payload as unknown as MailJob;
    const built = await this.build(job).catch((e: unknown) => {
      this.logger.warn(
        `메일 내용 준비 실패 job=${row.id}: ${describeError(e).split('\n')[0]}`,
      );
      return null;
    });
    if (!built)
      return this.finish(
        row.id,
        OutboxStatus.PENDING,
        'BUILD_ERROR',
        row.attempts,
      );
    if ('skip' in built)
      return this.finish(
        row.id,
        OutboxStatus.PUBLISHED,
        `SKIPPED_${built.skip}`,
      );

    const result = await this.mail.send(built.message, 1);
    if (result.ok) return this.finish(row.id, OutboxStatus.PUBLISHED, null);
    if (result.kind === 'retryable')
      return this.finish(
        row.id,
        OutboxStatus.PENDING,
        'RETRYABLE',
        row.attempts,
      );
    return this.finish(
      row.id,
      OutboxStatus.FAILED,
      result.kind === 'ambiguous'
        ? 'AMBIGUOUS (재발송 안 함)'
        : `${result.kind ?? 'unknown'}`.toUpperCase(),
    );
  }

  private async finish(
    id: number,
    status: OutboxStatus,
    note: string | null,
    attempts = 0,
  ) {
    let next = status;
    let availableAt: Date | undefined;
    if (status === OutboxStatus.PENDING) {
      if (attempts >= MAX_ATTEMPTS) next = OutboxStatus.FAILED;
      else
        availableAt = new Date(
          Date.now() + Math.min(2 ** attempts * 5000, 10 * 60 * 1000),
        );
    }
    await this.prisma.outboxEvent.updateMany({
      where: { id, claimedBy: this.workerId },
      data: {
        status: next,
        claimedUntil: null,
        lastError: note,
        ...(availableAt && { availableAt }),
        ...(next === OutboxStatus.PUBLISHED && { publishedAt: new Date() }),
      },
    });
  }

  /** 보낼 시점의 최신 정보로 메일을 만든다 (이메일 변경·인증·알림 설정 반영) */
  private async build(job: MailJob) {
    const [member, booking] = await Promise.all([
      this.prisma.member.findUnique({
        where: { id: job.memberId },
        select: {
          memberEmail: true,
          emailVerifiedAt: true,
          memberNickname: true,
          memberStatus: true,
          preference: { select: { notificationPreferences: true } },
        },
      }),
      this.prisma.booking.findUnique({
        where: { id: job.bookingId },
        select: {
          id: true,
          talentTitle: true,
          startAt: true,
          requiredTimeCoin: true,
          requesterId: true,
          requester: { select: { memberNickname: true, memberStatus: true } },
          provider: { select: { memberNickname: true, memberStatus: true } },
        },
      }),
    ]);
    if (!member || !booking) return { skip: 'NOT_FOUND' } as const;
    if (member.memberStatus !== MemberStatus.ACTIVE)
      return { skip: 'INACTIVE' } as const;
    // 인증되지 않은 주소로는 거래 정보를 보내지 않는다 (다른 사람 주소일 수 있음)
    if (!member.memberEmail || !member.emailVerifiedAt)
      return { skip: 'NO_VERIFIED_EMAIL' } as const;
    const prefs = member.preference?.notificationPreferences as
      { trade?: boolean } | null | undefined;
    if (prefs?.trade === false) return { skip: 'PREFERENCE_OFF' } as const;

    const isRequester = booking.requesterId === job.memberId;
    const data: TradeMailData = {
      nickname: member.memberNickname,
      counterpart: displayNickname(
        isRequester ? booking.provider : booking.requester,
      ),
      talentTitle: booking.talentTitle,
      startAt: booking.startAt,
      coins: booking.requiredTimeCoin,
      link: `${this.webOrigin}${job.template === 'SETTLEMENT_COMPLETED' ? '/my/coin/history' : `/my/trades/${booking.id}`}`,
    };
    const render = {
      BOOKING_REQUESTED: MailTemplates.bookingRequested,
      BOOKING_CONFIRMED: MailTemplates.bookingConfirmed,
      BOOKING_CANCELLED: MailTemplates.bookingCancelled,
      TRADE_COMPLETED: MailTemplates.tradeCompleted,
      SETTLEMENT_COMPLETED: MailTemplates.settlementCompleted,
    }[job.template];
    return {
      message: {
        to: member.memberEmail,
        template: job.template,
        ...render(data),
      },
    };
  }
}
