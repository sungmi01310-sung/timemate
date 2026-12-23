import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { describeError } from '../../common/util/error-log.util.js';

interface Check {
  name: string;
  description: string;
  /** 위반 행의 대표 id 를 돌려주는 조회 (최대 20건) */
  sql: Prisma.Sql;
}

/** 원장·지갑·잠금·정산 무결성 조건 — 모두 0 건이어야 한다 (읽기 전용) */
const CHECKS: Check[] = [
  {
    name: 'negative_balance',
    description: '사용 가능·잠금 잔액이 음수인 지갑',
    sql: Prisma.sql`SELECT id FROM tbl_wallet WHERE availableBalance < 0 OR lockedBalance < 0 LIMIT 20`,
  },
  {
    name: 'locked_vs_active_locks',
    description: '지갑 잠금 잔액 ≠ 활성(LOCKED) 잠금 합계',
    sql: Prisma.sql`SELECT w.id FROM tbl_wallet w
      LEFT JOIN (SELECT walletId, SUM(amount) s FROM tbl_coin_lock WHERE status = 'LOCKED' GROUP BY walletId) l ON l.walletId = w.id
      WHERE w.lockedBalance <> COALESCE(l.s, 0) LIMIT 20`,
  },
  {
    name: 'ledger_vs_wallet',
    description: '원장 변화량 합계로 설명되지 않는 지갑 잔액',
    sql: Prisma.sql`SELECT w.id FROM tbl_wallet w
      LEFT JOIN (SELECT walletId, SUM(availableDelta) a, SUM(lockedDelta) k FROM tbl_coin_ledger GROUP BY walletId) g ON g.walletId = w.id
      WHERE w.availableBalance <> COALESCE(g.a, 0) OR w.lockedBalance <> COALESCE(g.k, 0) LIMIT 20`,
  },
  {
    name: 'lock_vs_required_coin',
    description: '잠금 수량 ≠ 거래 필요 코인(스냅샷)',
    sql: Prisma.sql`SELECT c.bookingId AS id FROM tbl_coin_lock c JOIN tbl_booking b ON b.id = c.bookingId WHERE c.amount <> b.requiredTimeCoin LIMIT 20`,
  },
  {
    name: 'lock_state_vs_trade',
    description:
      '잠금 상태와 거래 상태 불일치 (정산된 잠금인데 미완료, 반환된 잠금인데 미취소, 활성 잠금인데 종료된 거래)',
    sql: Prisma.sql`SELECT c.bookingId AS id FROM tbl_coin_lock c JOIN tbl_booking b ON b.id = c.bookingId
      WHERE (c.status = 'SETTLED' AND b.status <> 'COMPLETED')
         OR (c.status = 'RELEASED' AND b.status <> 'CANCELLED')
         OR (c.status = 'LOCKED' AND b.status NOT IN ('CONFIRMED', 'DISPUTED')) LIMIT 20`,
  },
  {
    name: 'confirmed_without_lock',
    description: '확정 이후 상태인데 잠금 기록이 없는 거래',
    sql: Prisma.sql`SELECT b.id FROM tbl_booking b LEFT JOIN tbl_coin_lock c ON c.bookingId = b.id
      WHERE b.status IN ('CONFIRMED', 'DISPUTED', 'COMPLETED') AND c.id IS NULL LIMIT 20`,
  },
  {
    name: 'completed_without_settlement',
    description: '완료됐는데 정산 기록이 없는 거래',
    sql: Prisma.sql`SELECT b.id FROM tbl_booking b LEFT JOIN tbl_settlement s ON s.bookingId = b.id WHERE b.status = 'COMPLETED' AND s.id IS NULL LIMIT 20`,
  },
  {
    name: 'settle_and_refund',
    description: '같은 거래에 정산과 반환이 함께 있음',
    sql: Prisma.sql`SELECT a.bookingId AS id FROM tbl_coin_ledger a JOIN tbl_coin_ledger r ON a.bookingId = r.bookingId
      WHERE a.type = 'SETTLE_EARN' AND r.type = 'REFUND' LIMIT 20`,
  },
  {
    name: 'settlement_amount_mismatch',
    description: '정산 차감량 ≠ 적립량',
    sql: Prisma.sql`SELECT o.bookingId AS id FROM tbl_coin_ledger o JOIN tbl_coin_ledger i ON o.bookingId = i.bookingId
      WHERE o.type = 'SETTLE_SPEND' AND i.type = 'SETTLE_EARN' AND -o.lockedDelta <> i.availableDelta LIMIT 20`,
  },
];

export interface ReconciliationReport {
  checkedAt: string;
  ok: boolean;
  totals: {
    wallets: number;
    available: number;
    locked: number;
    issued: number;
    forfeited: number;
    conserved: boolean;
  };
  issues: {
    check: string;
    description: string;
    count: number;
    sampleIds: number[];
  }[];
  outbox: Record<string, number>;
}

/**
 * 정합성 점검 (Reconciliation, STEP 15) — 읽기 전용
 *
 * 불일치가 있어도 잔액을 자동으로 고치지 않는다(원인을 가리지 않기 위해). 로그·응답으로 알리고 사람이 확인한다.
 * 총량 보존: 보유 합계(사용 가능 + 잠금) = 초기 발행 − 탈퇴 소멸 (사용자 간 이동·잠금·정산·반환은 합계를 바꾸지 않음)
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger('Reconciliation');

  constructor(private readonly prisma: PrismaService) {}

  async run(): Promise<ReconciliationReport> {
    const issues: ReconciliationReport['issues'] = [];
    for (const c of CHECKS) {
      const rows = await this.prisma.$queryRaw<{ id: number | bigint }[]>(
        c.sql,
      );
      if (rows.length)
        issues.push({
          check: c.name,
          description: c.description,
          count: rows.length,
          sampleIds: rows.map((r) => Number(r.id)),
        });
    }
    const [w] = await this.prisma.$queryRaw<
      { n: bigint; a: number | null; k: number | null }[]
    >`
      SELECT COUNT(*) n, SUM(availableBalance) a, SUM(lockedBalance) k FROM tbl_wallet`;
    const [g] = await this.prisma.$queryRaw<
      { issued: number | null; forfeited: number | null }[]
    >`
      SELECT SUM(CASE WHEN type = 'INITIAL_GRANT' THEN availableDelta ELSE 0 END) issued,
             SUM(CASE WHEN type = 'WITHDRAWAL_FORFEIT' THEN -availableDelta ELSE 0 END) forfeited
      FROM tbl_coin_ledger`;
    const available = Number(w.a ?? 0);
    const locked = Number(w.k ?? 0);
    const issued = Number(g.issued ?? 0);
    const forfeited = Number(g.forfeited ?? 0);
    const conserved = available + locked === issued - forfeited;
    if (!conserved)
      issues.push({
        check: 'total_supply',
        description: '보유 합계 ≠ 초기 발행 − 탈퇴 소멸',
        count: 1,
        sampleIds: [],
      });

    const outboxRows = await this.prisma.outboxEvent.groupBy({
      by: ['status'],
      _count: { _all: true },
      where: { status: { not: 'PUBLISHED' } },
    });
    const report: ReconciliationReport = {
      checkedAt: new Date().toISOString(),
      ok: issues.length === 0,
      totals: {
        wallets: Number(w.n),
        available,
        locked,
        issued,
        forfeited,
        conserved,
      },
      issues,
      outbox: Object.fromEntries(
        outboxRows.map((r) => [r.status, r._count._all]),
      ),
    };
    return report;
  }

  /** 매일 04:10 (KST) 자동 점검 — 불일치는 경고 로그로만 남긴다 */
  @Cron('0 10 4 * * *', { timeZone: 'Asia/Seoul' })
  async scheduled() {
    try {
      const r = await this.run();
      if (r.ok)
        this.logger.log(
          `정합성 점검 정상 (지갑 ${r.totals.wallets}개, 보유 ${r.totals.available + r.totals.locked} TC)`,
        );
      else
        this.logger.warn(
          `정합성 불일치 ${r.issues.map((i) => `${i.check}=${i.count}[${i.sampleIds.slice(0, 5).join(',')}]`).join(' ')}`,
        );
    } catch (e) {
      this.logger.error(`정합성 점검 실패: ${describeError(e)}`);
    }
  }
}
