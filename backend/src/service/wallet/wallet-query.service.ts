import { Injectable } from '@nestjs/common';
import { BookingStatus, LedgerType, type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletService } from './wallet.service.js';
import { LEDGER_FILTER, STATISTICS_RANGES } from '../../config/coin.constants.js';
import { addDays, kstDateTimeToUtc, toKstIso, toKstParts, todayKst } from '../../common/util/kst-time.util.js';
import { displayNickname } from '../../common/util/display-name.util.js';
import type { WalletHistoryQuery, WalletStatisticsQuery } from '../../domain/dto/wallet.dto.js';
import type {
  LedgerPageResponse,
  WalletResponse,
  WalletStatisticsResponse,
  WalletSummaryResponse,
} from '../../domain/response/wallet.response.js';

const MEMBER = { select: { id: true, memberNickname: true, memberStatus: true } } as const;

/** 정산 원장의 코인 수 (적립: +available, 사용: -locked) */
const earnedOf = (r: { type: LedgerType; availableDelta: number }) => (r.type === LedgerType.SETTLE_EARN ? r.availableDelta : 0);
const spentOf = (r: { type: LedgerType; lockedDelta: number }) => (r.type === LedgerType.SETTLE_SPEND ? -r.lockedDelta : 0);

/**
 * 지갑 조회 전용 서비스 (읽기만 한다) — 항상 "로그인한 회원 본인" 지갑만 조회
 */
@Injectable()
export class WalletQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly walletService: WalletService,
  ) {}

  async me(memberId: number): Promise<WalletResponse> {
    await this.walletService.ensureWallet(memberId);
    const w = await this.prisma.wallet.findUniqueOrThrow({ where: { memberId }, include: { member: MEMBER } });
    return {
      memberId,
      nickname: w.member.memberNickname,
      availableBalance: w.availableBalance,
      lockedBalance: w.lockedBalance,
      totalBalance: w.availableBalance + w.lockedBalance,
      totalEarned: w.totalEarned,
      totalSpent: w.totalSpent,
      updatedAt: toKstIso(w.updatedAt),
    };
  }

  async history(memberId: number, q: WalletHistoryQuery): Promise<LedgerPageResponse> {
    const wallet = await this.walletService.ensureWallet(memberId);
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 10;
    const where: Prisma.CoinLedgerWhereInput = {
      walletId: wallet.id,
      ...(q.type ? { type: { in: [...LEDGER_FILTER[q.type]] } } : {}),
      ...(q.from || q.to
        ? {
            createdAt: {
              ...(q.from ? { gte: kstDateTimeToUtc(q.from, 0) } : {}),
              ...(q.to ? { lt: kstDateTimeToUtc(addDays(q.to, 1), 0) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.coinLedger.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { booking: { select: { id: true, talentTitle: true, status: true, requesterId: true, requester: MEMBER, provider: MEMBER } } },
      }),
      this.prisma.coinLedger.count({ where }),
    ]);
    return {
      items: rows.map((r) => {
        const b = r.booking;
        const other = b ? (b.requesterId === memberId ? b.provider : b.requester) : null;
        return {
          id: r.id,
          type: r.type,
          availableDelta: r.availableDelta,
          lockedDelta: r.lockedDelta,
          availableBalanceAfter: r.availableBalanceAfter,
          lockedBalanceAfter: r.lockedBalanceAfter,
          description: r.description,
          bookingId: r.bookingId,
          talentTitle: b?.talentTitle ?? null,
          bookingStatus: b?.status ?? null,
          counterpart: other ? { id: other.id, nickname: displayNickname(other) } : null,
          createdAt: toKstIso(r.createdAt),
        };
      }),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async summary(memberId: number, now = new Date()): Promise<WalletSummaryResponse> {
    const wallet = await this.walletService.ensureWallet(memberId);
    const month = todayKst(now).slice(0, 7);
    const monthStart = kstDateTimeToUtc(`${month}-01`, 0);
    const [monthRows, provided, used, activeTrades] = await Promise.all([
      this.prisma.coinLedger.findMany({
        where: { walletId: wallet.id, type: { in: [LedgerType.SETTLE_EARN, LedgerType.SETTLE_SPEND] }, createdAt: { gte: monthStart } },
        select: { type: true, availableDelta: true, lockedDelta: true },
      }),
      this.prisma.booking.aggregate({ where: { providerId: memberId, status: BookingStatus.COMPLETED }, _sum: { durationMinutes: true } }),
      this.prisma.booking.aggregate({ where: { requesterId: memberId, status: BookingStatus.COMPLETED }, _sum: { durationMinutes: true } }),
      this.prisma.booking.count({
        where: { OR: [{ providerId: memberId }, { requesterId: memberId }], status: { in: [BookingStatus.CONFIRMED, BookingStatus.DISPUTED] } },
      }),
    ]);
    return {
      month,
      monthEarned: monthRows.reduce((s, r) => s + earnedOf(r), 0),
      monthSpent: monthRows.reduce((s, r) => s + spentOf(r), 0),
      providedMinutes: provided._sum.durationMinutes ?? 0,
      usedMinutes: used._sum.durationMinutes ?? 0,
      activeTrades,
    };
  }

  /** 날짜별 적립·사용 (KST, 정산 원장 기준) */
  async statistics(memberId: number, q: WalletStatisticsQuery, now = new Date()): Promise<WalletStatisticsResponse> {
    const wallet = await this.walletService.ensureWallet(memberId);
    const range = q.range ?? '7d';
    const to = todayKst(now);
    const from = addDays(to, -(STATISTICS_RANGES[range] - 1));
    const rows = await this.prisma.coinLedger.findMany({
      where: { walletId: wallet.id, type: { in: [LedgerType.SETTLE_EARN, LedgerType.SETTLE_SPEND] }, createdAt: { gte: kstDateTimeToUtc(from, 0) } },
      select: { type: true, availableDelta: true, lockedDelta: true, createdAt: true },
    });
    const byDate = new Map<string, { earned: number; spent: number }>();
    for (let i = 0; i < STATISTICS_RANGES[range]; i++) byDate.set(addDays(from, i), { earned: 0, spent: 0 });
    for (const r of rows) {
      const p = byDate.get(toKstParts(r.createdAt).dateKey);
      if (!p) continue;
      p.earned += earnedOf(r);
      p.spent += spentOf(r);
    }
    const points = [...byDate].map(([date, v]) => ({ date, ...v }));
    return {
      range,
      from,
      to,
      totalEarned: points.reduce((s, p) => s + p.earned, 0),
      totalSpent: points.reduce((s, p) => s + p.spent, 0),
      points,
    };
  }
}
