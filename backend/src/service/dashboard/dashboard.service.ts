import { Injectable } from '@nestjs/common';
import {
  BookingStatus,
  ChallengeParticipantStatus,
  LedgerType,
  MemberStatus,
  StudyGroupStatus,
  StudyMemberStatus,
  TalentStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletQueryService } from '../wallet/wallet-query.service.js';
import { CalendarService } from '../calendar/calendar.service.js';
import { addDays, dateKeyToDbDate, kstDateTimeToUtc, toKstIso, todayKst } from '../../common/util/kst-time.util.js';
import { UPCOMING_DAYS, UPCOMING_LIMIT } from '../../config/calendar.constants.js';
import type { ActivitySummaryQuery } from '../../domain/dto/dashboard.dto.js';
import type { ActivitySummaryResponse, DashboardRecentResponse, DashboardResponse } from '../../domain/response/dashboard.response.js';

/** 진행 중인 거래 = 끝나지 않은 거래 (신청 대기 · 수락 · 확정 · 진행 · 분쟁) */
const ACTIVE_TRADE: BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.ACCEPTED,
  BookingStatus.CONFIRMED,
  BookingStatus.IN_PROGRESS,
  BookingStatus.DISPUTED,
];
const LIVE_GROUP: StudyGroupStatus[] = [StudyGroupStatus.RECRUITING, StudyGroupStatus.CLOSED, StudyGroupStatus.IN_PROGRESS];
const TRADE_LABEL: Record<BookingStatus, string> = {
  PENDING: '교환 신청',
  ACCEPTED: '신청 수락',
  REJECTED: '신청 거절',
  CANCELLED: '거래 취소',
  CONFIRMED: '거래 확정',
  IN_PROGRESS: '거래 진행',
  COMPLETED: '거래 완료',
  DISPUTED: '분쟁 접수',
};
/** 최근 활동에 보여 줄 원장 — LOCK·반환은 거래 기록과 겹치므로 제외 (실적으로도 세지 않는다) */
const COIN_LABEL: Partial<Record<LedgerType, string>> = {
  INITIAL_GRANT: '가입 축하 코인을 받았어요',
  SETTLE_EARN: 'Time Coin 을 적립했어요',
  SETTLE_SPEND: 'Time Coin 을 사용했어요',
};
const NICK = { select: { memberNickname: true, memberStatus: true } } as const;
const nickOf = (m: { memberNickname: string; memberStatus: MemberStatus }) => (m.memberStatus === MemberStatus.WITHDRAWN ? '탈퇴한 회원' : m.memberNickname);
const RECENT_LIMIT = 8;
const PREVIEW = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);

/**
 * 개인 대시보드 — 이미 있는 원본 데이터(지갑·원장·예약·모임·챌린지·게시글)를 그때그때 집계한다.
 * - 캐시하지 않는다 (승인안 #4): 잔액·거래 상태가 바로 반영되어야 하고, 회원 1명 기준 count/aggregate 라 가볍다
 * - 적립·사용은 정산 원장(SETTLE_EARN/SPEND)만 센다 → LOCK·반환을 실적으로 중복 계산하지 않음
 * - 시간·건수는 COMPLETED 거래만 센다
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly walletQuery: WalletQueryService,
    private readonly calendar: CalendarService,
  ) {}

  async dashboard(memberId: number, now = new Date()): Promise<DashboardResponse> {
    const today = todayKst(now);
    const [member, wallet, summary, counts, upcoming, trades, activeTradeCount, recent] = await Promise.all([
      this.prisma.member.findUniqueOrThrow({
        where: { id: memberId },
        select: { id: true, memberNickname: true, memberIntroduction: true, memberProfile: true },
      }),
      this.walletQuery.me(memberId),
      this.walletQuery.summary(memberId, now),
      this.counts(memberId, today),
      this.upcoming(memberId, now, today),
      this.prisma.booking.findMany({
        where: { OR: [{ providerId: memberId }, { requesterId: memberId }], status: { in: ACTIVE_TRADE } },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
        take: 5,
        select: {
          id: true, talentTitle: true, status: true, providerId: true, startAt: true, endAt: true, requiredTimeCoin: true,
          provider: NICK, requester: NICK, chatRoom: { select: { id: true } },
        },
      }),
      this.prisma.booking.count({ where: { OR: [{ providerId: memberId }, { requesterId: memberId }], status: { in: ACTIVE_TRADE } } }),
      this.recent(memberId),
    ]);

    return {
      profile: { id: member.id, nickname: member.memberNickname, introduction: member.memberIntroduction, avatarUrl: member.memberProfile },
      coin: {
        month: summary.month,
        totalBalance: wallet.totalBalance,
        availableBalance: wallet.availableBalance,
        lockedBalance: wallet.lockedBalance,
        monthEarned: summary.monthEarned,
        monthSpent: summary.monthSpent,
      },
      activity: { providedMinutes: summary.providedMinutes, usedMinutes: summary.usedMinutes, ...counts },
      upcoming,
      activeTrades: trades.map((b) => {
        const isProvider = b.providerId === memberId;
        return {
          bookingId: b.id,
          talentTitle: b.talentTitle,
          status: b.status,
          role: isProvider ? 'PROVIDER' : 'REQUESTER',
          counterpartNickname: nickOf(isProvider ? b.requester : b.provider),
          startAt: toKstIso(b.startAt),
          endAt: toKstIso(b.endAt),
          requiredTimeCoin: b.requiredTimeCoin,
          chatRoomId: b.chatRoom?.id ?? null,
        };
      }),
      activeTradeCount,
      recent,
    };
  }

  /** 성장 기록 — 기간별 (KST). 코인 그래프는 지갑 통계를 그대로 재사용한다 */
  async activitySummary(memberId: number, q: ActivitySummaryQuery, now = new Date()): Promise<ActivitySummaryResponse> {
    const coin = await this.walletQuery.statistics(memberId, { range: q.period ?? '7d' }, now);
    const since = kstDateTimeToUtc(coin.from, 0);
    const completedWhere = { status: BookingStatus.COMPLETED, completedAt: { gte: since } };
    const [provided, used, completedTrades, checkIns, posts, comments] = await Promise.all([
      this.prisma.booking.aggregate({ where: { providerId: memberId, ...completedWhere }, _sum: { durationMinutes: true } }),
      this.prisma.booking.aggregate({ where: { requesterId: memberId, ...completedWhere }, _sum: { durationMinutes: true } }),
      this.prisma.booking.count({ where: { OR: [{ providerId: memberId }, { requesterId: memberId }], ...completedWhere } }),
      this.prisma.challengeCheckIn.count({ where: { participant: { memberId }, checkInDate: { gte: dateKeyToDbDate(coin.from) } } }),
      this.prisma.post.count({ where: { authorId: memberId, deletedAt: null, createdAt: { gte: since } } }),
      this.prisma.comment.count({ where: { authorId: memberId, deletedAt: null, createdAt: { gte: since } } }),
    ]);
    return {
      period: coin.range,
      from: coin.from,
      to: coin.to,
      coin,
      providedMinutes: provided._sum.durationMinutes ?? 0,
      usedMinutes: used._sum.durationMinutes ?? 0,
      completedTrades,
      checkIns,
      posts,
      comments,
    };
  }

  private async counts(memberId: number, today: string) {
    const [completedTrades, talentCount, studyCount, challengeCount] = await Promise.all([
      this.prisma.booking.count({ where: { OR: [{ providerId: memberId }, { requesterId: memberId }], status: BookingStatus.COMPLETED } }),
      this.prisma.talent.count({ where: { providerId: memberId, status: TalentStatus.ACTIVE } }),
      this.prisma.studyGroup.count({
        where: { status: { in: LIVE_GROUP }, OR: [{ ownerId: memberId }, { members: { some: { memberId, status: StudyMemberStatus.APPROVED } } }] },
      }),
      this.prisma.challengeParticipant.count({
        where: { memberId, status: ChallengeParticipantStatus.ACTIVE, challenge: { endDate: { gte: dateKeyToDbDate(today) } } },
      }),
    ]);
    return { completedTrades, talentCount, studyCount, challengeCount };
  }

  /**
   * 다가오는 일정 — 캘린더 조회를 그대로 쓰고,
   * 이미 시작해서 계속되는 종일 기간(진행 중인 모임·챌린지)은 매일 같은 항목이 되므로 "오늘 이후 시작"만 남긴다
   */
  private async upcoming(memberId: number, now: Date, today: string) {
    const end = kstDateTimeToUtc(addDays(today, UPCOMING_DAYS), 0);
    const events = await this.calendar.collect(memberId, now, end, now);
    const todayStart = kstDateTimeToUtc(today, 0).getTime();
    return events
      .filter((e) => (e.allDay ? new Date(e.startAt).getTime() >= todayStart : new Date(e.endAt).getTime() > now.getTime()))
      .slice(0, UPCOMING_LIMIT);
  }

  private async recent(memberId: number): Promise<DashboardRecentResponse[]> {
    const [histories, ledgers, posts, comments, checkIns] = await Promise.all([
      this.prisma.bookingStatusHistory.findMany({
        where: { booking: { OR: [{ providerId: memberId }, { requesterId: memberId }] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_LIMIT,
        select: { id: true, bookingId: true, newStatus: true, createdAt: true, booking: { select: { talentTitle: true } } },
      }),
      this.prisma.coinLedger.findMany({
        where: { wallet: { memberId }, type: { in: Object.keys(COIN_LABEL) as LedgerType[] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_LIMIT,
        select: { id: true, type: true, availableDelta: true, lockedDelta: true, description: true, bookingId: true, createdAt: true },
      }),
      this.prisma.post.findMany({
        where: { authorId: memberId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: { id: true, title: true, createdAt: true },
      }),
      this.prisma.comment.findMany({
        where: { authorId: memberId, deletedAt: null, post: { deletedAt: null } },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: { id: true, content: true, postId: true, createdAt: true, post: { select: { title: true } } },
      }),
      this.prisma.challengeCheckIn.findMany({
        where: { participant: { memberId } },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: { id: true, createdAt: true, participant: { select: { challenge: { select: { id: true, title: true } } } } },
      }),
    ]);

    const items: (DashboardRecentResponse & { sort: number })[] = [
      ...histories.map((h) => ({
        id: `TRADE-${h.id}`,
        type: 'TRADE' as const,
        title: TRADE_LABEL[h.newStatus],
        description: h.booking.talentTitle,
        amount: null,
        url: `/my/trades/${h.bookingId}`,
        at: toKstIso(h.createdAt),
        sort: h.createdAt.getTime(),
      })),
      ...ledgers.map((l) => ({
        id: `COIN-${l.id}`,
        type: 'COIN' as const,
        title: COIN_LABEL[l.type] ?? l.description,
        description: l.description,
        // 정산 사용은 잠금에서 빠지므로(lockedDelta) 그 값을 사용 금액으로 보여 준다
        amount: l.type === LedgerType.SETTLE_SPEND ? l.lockedDelta : l.availableDelta,
        url: l.bookingId ? `/my/trades/${l.bookingId}` : '/my/coin/history',
        at: toKstIso(l.createdAt),
        sort: l.createdAt.getTime(),
      })),
      ...posts.map((p) => ({
        id: `POST-${p.id}`,
        type: 'POST' as const,
        title: '게시글을 작성했어요',
        description: p.title,
        amount: null,
        url: `/community/${p.id}`,
        at: toKstIso(p.createdAt),
        sort: p.createdAt.getTime(),
      })),
      ...comments.map((c) => ({
        id: `COMMENT-${c.id}`,
        type: 'COMMENT' as const,
        title: `'${PREVIEW(c.post.title)}'에 댓글을 남겼어요`,
        description: PREVIEW(c.content),
        amount: null,
        url: `/community/${c.postId}`,
        at: toKstIso(c.createdAt),
        sort: c.createdAt.getTime(),
      })),
      ...checkIns.map((ci) => ({
        id: `CHECK_IN-${ci.id}`,
        type: 'CHECK_IN' as const,
        title: '챌린지를 인증했어요',
        description: ci.participant.challenge.title,
        amount: null,
        url: `/community/challenges/${ci.participant.challenge.id}`,
        at: toKstIso(ci.createdAt),
        sort: ci.createdAt.getTime(),
      })),
    ];
    return items
      .sort((a, b) => b.sort - a.sort)
      .slice(0, RECENT_LIMIT)
      .map(({ sort: _sort, ...rest }) => rest);
  }
}
