import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { BookingStatus, LedgerType, MemberStatus, Prisma, StudyMemberRole, StudyMemberStatus } from '@prisma/client';
import type { RedisClientType } from 'redis';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS_CLIENT } from '../../module/redis/redis.constants.js';
import { PUBLIC_TALENT_WHERE } from '../../repository/talent/talent.repository.js';
import { addDays, dateKeyToDbDate, dayOfWeekOf, diffDays, kstDateTimeToUtc, toKstIso, toKstParts, todayKst } from '../../common/util/kst-time.util.js';
import {
  BADGES,
  HEATMAP_WEEKS,
  PUBLIC_STATS_CACHE_KEY,
  PUBLIC_STATS_CACHE_SECONDS,
  STAT_CUSTOM_MAX_DAYS,
  type StatBucket,
  type StatPeriod,
} from '../../config/statistics.constants.js';
import type { StatisticsQuery } from '../../domain/dto/statistics.dto.js';
import type {
  BadgeResponse,
  PublicSummaryResponse,
  StatActivityResponse,
  StatCategoriesResponse,
  StatCommunityResponse,
  StatSummaryResponse,
  StatTradesResponse,
  StatWalletResponse,
} from '../../domain/response/statistics.response.js';

/** 응답에 넣는 기간 정보 (StatRangeResponse 와 같은 모양의 일반 객체) */
interface RangeOut {
  period: StatPeriod;
  from: string;
  to: string;
  bucket: StatBucket;
}
interface Range extends RangeOut {
  /** UTC [since, until) */
  since: Date;
  until: Date;
}
interface Bucket {
  key: string;
  start: string;
  end: string;
}

/** 히트맵 단계 경계 — count ≥ 1·2·4·7 → 1~4단계 */
const HEATMAP_THRESHOLDS = [1, 2, 4, 7];
const levelOf = (count: number) => HEATMAP_THRESHOLDS.filter((t) => count >= t).length;

/** 정산 원장만 실적으로 센다 — 잠금(LOCK)·반환(REFUND)·초기 지급·탈퇴 소멸은 적립·사용이 아니다 */
const SETTLE_TYPES = [LedgerType.SETTLE_EARN, LedgerType.SETTLE_SPEND];

/**
 * 개인 통계 · 공개 통계 (STEP 11)
 *
 * - 모두 서버에서 집계해 묶음(일·주·월)별 숫자만 내려준다. 원본 행(거래·원장·글)을 화면에 넘기지 않는다.
 * - 회원은 토큰에서만 정한다 → 다른 회원의 통계를 볼 수 있는 경로가 없다.
 * - 값이 없으면 0 그대로 준다 (그래프를 채우기 위한 가상의 수치를 만들지 않는다).
 * - 시간 실적은 "정산 완료(COMPLETED)" 거래만, 코인 실적은 정산 원장(SETTLE_EARN·SETTLE_SPEND)만 센다.
 * - 날짜는 KST 기준. DB(UTC) → +9시간으로 날짜를 정한다.
 * - 관리자 통계는 만들지 않는다 (관리자 권한 구조가 아직 없음).
 */
@Injectable()
export class StatisticsService {
  private readonly logger = new Logger('StatisticsService');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClientType,
  ) {}

  // ───────────────────────── 기간 · 묶음 ─────────────────────────

  private async range(memberId: number, q: StatisticsQuery, now: Date): Promise<Range> {
    const today = todayKst(now);
    const period: StatPeriod = q.period ?? '30d';
    let from: string;
    let to = today;
    let bucket: StatBucket;
    switch (period) {
      case '7d':
        [from, bucket] = [addDays(today, -6), 'day'];
        break;
      case '30d':
        [from, bucket] = [addDays(today, -29), 'day'];
        break;
      case '90d':
        [from, bucket] = [addDays(today, -89), 'week'];
        break;
      case 'year':
        [from, bucket] = [`${today.slice(0, 4)}-01-01`, 'month'];
        break;
      case 'all': {
        const m = await this.prisma.member.findUnique({ where: { id: memberId }, select: { memberCreatedAt: true } });
        from = toKstParts(m?.memberCreatedAt ?? now).dateKey;
        bucket = diffDays(from, today) < 31 ? 'day' : diffDays(from, today) < 184 ? 'week' : 'month';
        break;
      }
      case 'custom': {
        if (!q.from || !q.to) throw new BadRequestException('사용자 지정 기간은 시작일과 종료일이 모두 필요해요.');
        if (q.from > q.to) throw new BadRequestException('시작일이 종료일보다 늦어요.');
        if (q.to > today) throw new BadRequestException('종료일은 오늘까지 선택할 수 있어요.');
        if (diffDays(q.from, q.to) + 1 > STAT_CUSTOM_MAX_DAYS) throw new BadRequestException(`기간은 최대 ${STAT_CUSTOM_MAX_DAYS}일까지 볼 수 있어요.`);
        [from, to] = [q.from, q.to];
        const days = diffDays(from, to) + 1;
        bucket = days <= 31 ? 'day' : days <= 184 ? 'week' : 'month';
        break;
      }
    }
    return { period, from, to, bucket, since: kstDateTimeToUtc(from, 0), until: kstDateTimeToUtc(addDays(to, 1), 0) };
  }

  private static keyOf(dateKey: string, bucket: StatBucket) {
    if (bucket === 'day') return dateKey;
    if (bucket === 'month') return dateKey.slice(0, 7);
    return addDays(dateKey, -((dayOfWeekOf(dateKey) + 6) % 7)); // 월요일 시작 주
  }

  /** 기간 안의 모든 묶음 (값이 없어도 0 으로 자리를 만든다 — 실제 0) */
  private static buckets(r: Range): Bucket[] {
    const out: Bucket[] = [];
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
      const key = StatisticsService.keyOf(d, r.bucket);
      const last = out.at(-1);
      if (last?.key === key) last.end = d;
      else out.push({ key, start: d, end: d });
    }
    return out;
  }

  private static rangeOut(r: Range): RangeOut {
    return { period: r.period, from: r.from, to: r.to, bucket: r.bucket };
  }

  // ───────────────────────── 거래 · 분야 ─────────────────────────

  private completedBookings(memberId: number, r: Range) {
    return this.prisma.booking.findMany({
      where: {
        status: BookingStatus.COMPLETED,
        completedAt: { gte: r.since, lt: r.until },
        OR: [{ providerId: memberId }, { requesterId: memberId }],
      },
      select: { providerId: true, durationMinutes: true, completedAt: true, talent: { select: { category: true } } },
    });
  }

  async trades(memberId: number, q: StatisticsQuery, now = new Date()): Promise<StatTradesResponse> {
    const r = await this.range(memberId, q, now);
    const rows = await this.completedBookings(memberId, r);
    const points = StatisticsService.buckets(r).map((b) => ({ ...b, providedMinutes: 0, usedMinutes: 0, providedCount: 0, usedCount: 0 }));
    const byKey = new Map(points.map((p) => [p.key, p]));
    for (const b of rows) {
      const p = byKey.get(StatisticsService.keyOf(toKstParts(b.completedAt!).dateKey, r.bucket));
      if (!p) continue;
      if (b.providerId === memberId) {
        p.providedMinutes += b.durationMinutes;
        p.providedCount++;
      } else {
        p.usedMinutes += b.durationMinutes;
        p.usedCount++;
      }
    }
    return {
      ...StatisticsService.rangeOut(r),
      providedMinutes: points.reduce((s, p) => s + p.providedMinutes, 0),
      usedMinutes: points.reduce((s, p) => s + p.usedMinutes, 0),
      completedTrades: rows.length,
      points,
    };
  }

  async categories(memberId: number, q: StatisticsQuery, now = new Date()): Promise<StatCategoriesResponse> {
    const r = await this.range(memberId, q, now);
    const rows = await this.completedBookings(memberId, r);
    const map = new Map<string, { category: string; providedMinutes: number; usedMinutes: number; trades: number }>();
    for (const b of rows) {
      const c = b.talent.category;
      const v = map.get(c) ?? { category: c, providedMinutes: 0, usedMinutes: 0, trades: 0 };
      if (b.providerId === memberId) v.providedMinutes += b.durationMinutes;
      else v.usedMinutes += b.durationMinutes;
      v.trades++;
      map.set(c, v);
    }
    const items = [...map.values()].sort((a, b) => b.providedMinutes + b.usedMinutes - (a.providedMinutes + a.usedMinutes));
    return { ...StatisticsService.rangeOut(r), totalMinutes: items.reduce((s, i) => s + i.providedMinutes + i.usedMinutes, 0), items };
  }

  // ───────────────────────── Time Coin ─────────────────────────

  async wallet(memberId: number, q: StatisticsQuery, now = new Date()): Promise<StatWalletResponse> {
    const r = await this.range(memberId, q, now);
    const wallet = await this.prisma.wallet.findUnique({ where: { memberId }, select: { id: true, availableBalance: true, lockedBalance: true } });
    const rows = wallet
      ? await this.prisma.coinLedger.findMany({
          where: { walletId: wallet.id, type: { in: SETTLE_TYPES }, createdAt: { gte: r.since, lt: r.until } },
          select: { type: true, availableDelta: true, lockedDelta: true, createdAt: true },
        })
      : [];
    const points = StatisticsService.buckets(r).map((b) => ({ ...b, earned: 0, spent: 0 }));
    const byKey = new Map(points.map((p) => [p.key, p]));
    for (const l of rows) {
      const p = byKey.get(StatisticsService.keyOf(toKstParts(l.createdAt).dateKey, r.bucket));
      if (!p) continue;
      if (l.type === LedgerType.SETTLE_EARN) p.earned += l.availableDelta;
      else p.spent += -l.lockedDelta;
    }
    const earned = points.reduce((s, p) => s + p.earned, 0);
    const spent = points.reduce((s, p) => s + p.spent, 0);
    return {
      ...StatisticsService.rangeOut(r),
      earned,
      spent,
      net: earned - spent,
      availableBalance: wallet?.availableBalance ?? 0,
      lockedBalance: wallet?.lockedBalance ?? 0,
      points,
    };
  }

  // ───────────────────────── 커뮤니티 · 챌린지 ─────────────────────────

  async community(memberId: number, q: StatisticsQuery, now = new Date()): Promise<StatCommunityResponse> {
    const r = await this.range(memberId, q, now);
    const inRange = { gte: r.since, lt: r.until };
    const dateRange = { gte: dateKeyToDbDate(r.from), lte: dateKeyToDbDate(r.to) };
    const [posts, comments, checkIns, likesReceived, groupsJoined, groupsCreated, challengesJoined, participants] = await Promise.all([
      this.prisma.post.findMany({ where: { authorId: memberId, deletedAt: null, createdAt: inRange }, select: { createdAt: true } }),
      this.prisma.comment.findMany({ where: { authorId: memberId, deletedAt: null, createdAt: inRange }, select: { createdAt: true } }),
      this.prisma.challengeCheckIn.findMany({ where: { participant: { memberId }, checkInDate: dateRange }, select: { checkInDate: true } }),
      this.prisma.postLike.count({ where: { post: { authorId: memberId, deletedAt: null }, memberId: { not: memberId }, createdAt: inRange } }),
      this.prisma.studyGroupMember.count({ where: { memberId, role: StudyMemberRole.MEMBER, status: StudyMemberStatus.APPROVED, approvedAt: inRange } }),
      this.prisma.studyGroup.count({ where: { ownerId: memberId, createdAt: inRange } }),
      this.prisma.challengeParticipant.count({ where: { memberId, joinedAt: inRange } }),
      this.goalDates(memberId),
    ]);
    const points = StatisticsService.buckets(r).map((b) => ({ ...b, posts: 0, comments: 0, checkIns: 0 }));
    const byKey = new Map(points.map((p) => [p.key, p]));
    const at = (dateKey: string) => byKey.get(StatisticsService.keyOf(dateKey, r.bucket));
    for (const x of posts) {
      const p = at(toKstParts(x.createdAt).dateKey);
      if (p) p.posts++;
    }
    for (const x of comments) {
      const p = at(toKstParts(x.createdAt).dateKey);
      if (p) p.comments++;
    }
    for (const x of checkIns) {
      const p = at(x.checkInDate.toISOString().slice(0, 10));
      if (p) p.checkIns++;
    }
    return {
      ...StatisticsService.rangeOut(r),
      posts: posts.length,
      comments: comments.length,
      likesReceived,
      groupsJoined,
      groupsCreated,
      challengesJoined,
      checkIns: checkIns.length,
      challengeGoals: participants.filter((d) => d >= r.from && d <= r.to).length,
      points,
    };
  }

  /** 챌린지별 목표 인증 횟수를 채운 날 (KST 날짜) — 목표를 채운 챌린지만 */
  private async goalDates(memberId: number) {
    const ps = await this.prisma.challengeParticipant.findMany({
      where: { memberId },
      select: { challenge: { select: { targetCount: true } }, checkIns: { orderBy: { checkInDate: 'asc' }, select: { checkInDate: true } } },
    });
    return ps.filter((p) => p.checkIns.length >= p.challenge.targetCount).map((p) => p.checkIns[p.challenge.targetCount - 1].checkInDate.toISOString().slice(0, 10));
  }

  // ───────────────────────── 활동 (히트맵 · 연속 활동) ─────────────────────────

  /**
   * KST 날짜별 성장 활동 수 — 거래 완료 + 챌린지 인증 + 글 + 댓글
   * 로그인·조회는 세지 않는다. MySQL 에서 날짜별로 묶어 받는다 (원본 행을 가져오지 않음).
   */
  private async activityByDay(memberId: number, sinceKey?: string): Promise<Map<string, number>> {
    const since = sinceKey ? kstDateTimeToUtc(sinceKey, 0) : new Date(0);
    const sinceDate = sinceKey ? dateKeyToDbDate(sinceKey) : new Date(0);
    const rows = await this.prisma.$queryRaw<{ d: Date | string; c: unknown }[]>(Prisma.sql`
      SELECT t.d AS d, SUM(t.c) AS c FROM (
        SELECT DATE(DATE_ADD(completedAt, INTERVAL 9 HOUR)) AS d, COUNT(*) AS c FROM tbl_booking
          WHERE status = 'COMPLETED' AND completedAt >= ${since} AND (providerId = ${memberId} OR requesterId = ${memberId})
          GROUP BY DATE(DATE_ADD(completedAt, INTERVAL 9 HOUR))
        UNION ALL
        SELECT ci.checkInDate AS d, COUNT(*) AS c FROM tbl_challenge_check_in ci
          JOIN tbl_challenge_participant p ON p.id = ci.participantId
          WHERE p.memberId = ${memberId} AND ci.checkInDate >= ${sinceDate}
          GROUP BY ci.checkInDate
        UNION ALL
        SELECT DATE(DATE_ADD(createdAt, INTERVAL 9 HOUR)) AS d, COUNT(*) AS c FROM tbl_post
          WHERE authorId = ${memberId} AND deletedAt IS NULL AND createdAt >= ${since}
          GROUP BY DATE(DATE_ADD(createdAt, INTERVAL 9 HOUR))
        UNION ALL
        SELECT DATE(DATE_ADD(createdAt, INTERVAL 9 HOUR)) AS d, COUNT(*) AS c FROM tbl_comment
          WHERE authorId = ${memberId} AND deletedAt IS NULL AND createdAt >= ${since}
          GROUP BY DATE(DATE_ADD(createdAt, INTERVAL 9 HOUR))
      ) t GROUP BY t.d`);
    const map = new Map<string, number>();
    for (const row of rows) {
      const key = row.d instanceof Date ? row.d.toISOString().slice(0, 10) : String(row.d).slice(0, 10);
      map.set(key, Number(String(row.c)));
    }
    return map;
  }

  private static streaks(days: Set<string>, today: string) {
    const sorted = [...days].sort();
    let longest = 0;
    let run = 0;
    let prev: string | null = null;
    for (const d of sorted) {
      run = prev && addDays(prev, 1) === d ? run + 1 : 1;
      longest = Math.max(longest, run);
      prev = d;
    }
    // 오늘 활동이 없으면 어제까지 이어진 기록을 현재 연속으로 본다 (오늘은 아직 끝나지 않았으므로)
    let cur = 0;
    let d = days.has(today) ? today : addDays(today, -1);
    while (days.has(d)) {
      cur++;
      d = addDays(d, -1);
    }
    return { current: cur, longest };
  }

  async activity(memberId: number, now = new Date()): Promise<StatActivityResponse> {
    const today = todayKst(now);
    const thisSunday = addDays(today, -dayOfWeekOf(today));
    const from = addDays(thisSunday, -(HEATMAP_WEEKS - 1) * 7);
    const all = await this.activityByDay(memberId);
    const { current, longest } = StatisticsService.streaks(new Set(all.keys()), today);
    const days: StatActivityResponse['days'] = [];
    for (let d = from; d <= today; d = addDays(d, 1)) {
      const count = all.get(d) ?? 0;
      days.push({ date: d, count, level: levelOf(count) });
    }
    return {
      from,
      to: today,
      thresholds: HEATMAP_THRESHOLDS,
      activeDays: days.filter((x) => x.count > 0).length,
      totalActivities: days.reduce((s, x) => s + x.count, 0),
      currentStreak: current,
      longestStreak: longest,
      days,
    };
  }

  // ───────────────────────── 요약 · 배지 ─────────────────────────

  async summary(memberId: number, q: StatisticsQuery, now = new Date()): Promise<StatSummaryResponse> {
    const [trades, wallet, community, all] = await Promise.all([
      this.trades(memberId, q, now),
      this.wallet(memberId, q, now),
      this.community(memberId, q, now),
      this.activityByDay(memberId),
    ]);
    const today = todayKst(now);
    const { current, longest } = StatisticsService.streaks(new Set(all.keys()), today);
    let activeDays = 0;
    for (const d of all.keys()) if (d >= trades.from && d <= trades.to) activeDays++;
    return {
      period: trades.period,
      from: trades.from,
      to: trades.to,
      bucket: trades.bucket,
      providedMinutes: trades.providedMinutes,
      usedMinutes: trades.usedMinutes,
      completedTrades: trades.completedTrades,
      earnedCoins: wallet.earned,
      spentCoins: wallet.spent,
      checkIns: community.checkIns,
      posts: community.posts,
      comments: community.comments,
      activeDays,
      currentStreak: current,
      longestStreak: longest,
      badges: await this.badges(memberId, longest),
    };
  }

  /** 배지 — 가입 후 전체 기록으로 계산 (저장 테이블 없음, 코인 지급 없음) */
  private async badges(memberId: number, longestStreak: number): Promise<BadgeResponse[]> {
    const done = { status: BookingStatus.COMPLETED };
    const [trades, provided, used, study, goals] = await Promise.all([
      this.prisma.booking.count({ where: { ...done, OR: [{ providerId: memberId }, { requesterId: memberId }] } }),
      this.prisma.booking.aggregate({ where: { ...done, providerId: memberId }, _sum: { durationMinutes: true } }),
      this.prisma.booking.aggregate({ where: { ...done, requesterId: memberId }, _sum: { durationMinutes: true } }),
      this.prisma.studyGroupMember.count({ where: { memberId, status: StudyMemberStatus.APPROVED } }),
      this.goalDates(memberId),
    ]);
    const providedMinutes = provided._sum.durationMinutes ?? 0;
    const current: Record<(typeof BADGES)[number]['code'], number> = {
      FIRST_EXCHANGE: trades,
      PROVIDER_10H: providedMinutes,
      EXCHANGE_50H: providedMinutes + (used._sum.durationMinutes ?? 0),
      FIRST_STUDY: study,
      FIRST_CHALLENGE: goals.length,
      STREAK_7: longestStreak,
    };
    return BADGES.map((b) => ({ ...b, current: current[b.code], earned: current[b.code] >= b.target }));
  }

  // ───────────────────────── 공개 통계 (메인 페이지) ─────────────────────────

  /**
   * 서비스 전체 합계 4개 — 개별 회원 정보·거래 상세는 포함하지 않는다.
   * Redis 10분 캐시 (fail-open: Redis 장애면 MySQL 에서 바로 계산). 원본은 MySQL.
   */
  async publicSummary(now = new Date()): Promise<PublicSummaryResponse> {
    const cached = await this.cacheGet();
    if (cached) return cached;
    const done = { status: BookingStatus.COMPLETED };
    const [members, exchanged, completedTrades, activeTalents] = await Promise.all([
      this.prisma.member.count({ where: { memberStatus: MemberStatus.ACTIVE } }),
      this.prisma.booking.aggregate({ where: done, _sum: { durationMinutes: true } }),
      this.prisma.booking.count({ where: done }),
      this.prisma.talent.count({ where: PUBLIC_TALENT_WHERE }),
    ]);
    const value: PublicSummaryResponse = {
      members,
      exchangedMinutes: exchanged._sum.durationMinutes ?? 0,
      completedTrades,
      activeTalents,
      updatedAt: toKstIso(now),
    };
    await this.cacheSet(value);
    return value;
  }

  private async cacheGet(): Promise<PublicSummaryResponse | null> {
    if (!this.redis.isReady) return null;
    try {
      const raw = await this.redis.get(PUBLIC_STATS_CACHE_KEY);
      return raw ? (JSON.parse(raw) as PublicSummaryResponse) : null;
    } catch (e) {
      this.logger.warn(`공개 통계 캐시 읽기 실패 — MySQL 에서 계산: ${(e as Error).message}`);
      return null;
    }
  }

  private async cacheSet(value: PublicSummaryResponse) {
    if (!this.redis.isReady) return;
    try {
      await this.redis.set(PUBLIC_STATS_CACHE_KEY, JSON.stringify(value), { EX: PUBLIC_STATS_CACHE_SECONDS });
    } catch (e) {
      this.logger.warn(`공개 통계 캐시 저장 실패: ${(e as Error).message}`);
    }
  }
}
