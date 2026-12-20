import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { BookingStatus, ChallengeParticipantStatus, NotificationCategory } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationService, type NotifyInput } from './notification.service.js';
import { NotificationTriggers } from './notification-triggers.service.js';
import { addDays, dateKeyToDbDate, toKstIso, toKstParts } from '../../common/util/kst-time.util.js';
import {
  CHALLENGE_CHECKIN_REMIND_HOUR,
  CHALLENGE_NOTICE_HOUR,
  NOTIFICATION_SWEEP_HOURS,
  REMINDER_1H_MS,
  REMINDER_24H_MS,
} from '../../config/notification.constants.js';

/** "2026-12-21T19:00:00+09:00" → "12월 21일 19:00" */
const kstLabel = (d: Date) => {
  const iso = toKstIso(d);
  return `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일 ${iso.slice(11, 16)}`;
};

/**
 * 알림 스케줄러 (@nestjs/schedule — 승인안 #1)
 *
 * 중복 방지는 MySQL UNIQUE(recipientId, eventKey) 가 맡는다. 서버가 여러 대이거나 작업이 겹쳐도 알림은 1건.
 * Redis 는 쓰지 않는다. 각 작업은 이미 만든 키를 먼저 조회해 불필요한 INSERT 를 줄인다.
 * 작업 하나가 실패해도 로그만 남기고 다음 주기에 다시 시도한다.
 */
@Injectable()
export class NotificationScheduler {
  private readonly logger = new Logger('NotificationScheduler');
  private running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly triggers: NotificationTriggers,
  ) {}

  /** 같은 작업이 아직 돌고 있으면 이번 주기는 건너뛴다 */
  private async once(name: string, fn: () => Promise<void>) {
    if (this.running.has(name)) return;
    this.running.add(name);
    try {
      await fn();
    } catch (e) {
      this.logger.error(`${name}: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    } finally {
      this.running.delete(name);
    }
  }

  private async send(inputs: NotifyInput[]) {
    if (!inputs.length) return 0;
    const done = await this.notifications.existingKeys([...new Set(inputs.map((i) => i.recipientId))], [...new Set(inputs.map((i) => i.eventKey))]);
    let created = 0;
    for (const input of inputs) {
      if (done.has(`${input.recipientId}|${input.eventKey}`)) continue;
      if (await this.notifications.notify(input)) created++;
    }
    return created;
  }

  // ───────────────────────── 예약 리마인더 (24시간 전 · 1시간 전, 확정 예약만 — 승인안 #2) ─────────────────────────

  @Cron(CronExpression.EVERY_MINUTE)
  reminders() {
    return this.once('reminders', () => this.runReminders());
  }

  /**
   * CONFIRMED 이고 24시간 안에 시작하는 예약.
   * - 남은 시간 ≤ 1시간 → 1시간 전 알림
   * - 1시간 < 남은 시간 ≤ 24시간 → 24시간 전 알림
   * 그 시점보다 늦게 확정된 예약(예: 3시간 전에 확정)은 해당 리마인더를 보내지 않는다 (방금 확정한 사람에게 "하루 전" 알림은 어색).
   * eventKey 에 시작 시각을 넣어, 혹시 시각이 바뀌는 경우에도 새 시각 기준으로 다시 알린다.
   */
  async runReminders(now = new Date()) {
    const bookings = await this.prisma.booking.findMany({
      where: { status: BookingStatus.CONFIRMED, startAt: { gt: now, lte: new Date(now.getTime() + REMINDER_24H_MS) } },
      select: { id: true, requesterId: true, providerId: true, talentTitle: true, startAt: true, confirmedAt: true },
      take: 500,
    });
    const inputs: NotifyInput[] = [];
    for (const b of bookings) {
      const left = b.startAt.getTime() - now.getTime();
      const confirmedAt = (b.confirmedAt ?? b.startAt).getTime();
      const oneHour = left <= REMINDER_1H_MS;
      const mark = b.startAt.getTime() - (oneHour ? REMINDER_1H_MS : REMINDER_24H_MS);
      if (confirmedAt > mark) continue;
      for (const recipientId of [b.requesterId, b.providerId]) {
        inputs.push({
          recipientId,
          category: NotificationCategory.BOOKING,
          prefKey: 'reminder',
          type: oneHour ? 'REMINDER_1H' : 'REMINDER_24H',
          title: oneHour ? '1시간 뒤 재능 교환이 시작돼요' : '내일 재능 교환이 예정돼 있어요',
          content: `「${b.talentTitle}」 · ${kstLabel(b.startAt)} 시작`,
          referenceType: 'BOOKING',
          referenceId: b.id,
          linkUrl: `/my/trades/${b.id}`,
          eventKey: `reminder:${b.id}:${oneHour ? '1h' : '24h'}:${b.startAt.getTime()}`,
        });
      }
    }
    const created = await this.send(inputs);
    if (created) this.logger.log(`리마인더 ${created}건`);
  }

  // ───────────────────────── 거래 알림 유실 복구 ─────────────────────────

  /** 이벤트 처리 중 서버가 멈췄던 경우 대비 — 최근 24시간 상태 이력을 다시 훑는다 (이미 만든 알림은 건너뜀) */
  @Cron(CronExpression.EVERY_5_MINUTES)
  sweep() {
    return this.once('sweep', async () => {
      const rows = await this.prisma.bookingStatusHistory.findMany({
        where: { createdAt: { gte: new Date(Date.now() - NOTIFICATION_SWEEP_HOURS * 3600_000) } },
        distinct: ['bookingId'],
        select: { bookingId: true },
        take: 1000,
      });
      for (const r of rows) await this.triggers.syncBooking(r.bookingId);
    });
  }

  // ───────────────────────── 챌린지 (시작 · 종료 · 오늘 인증 리마인더) ─────────────────────────

  @Cron(CronExpression.EVERY_10_MINUTES)
  challenges() {
    return this.once('challenges', () => this.runChallenges());
  }

  /**
   * KST 기준
   * - 시작일 09시 이후: 참여자에게 "오늘 시작"
   * - 종료일 다음 날 09시 이후: 참여자에게 "종료 · n/목표 회 인증"
   * - 진행 중 20시 이후: 오늘 아직 인증하지 않은 참여자에게 리마인더 (하루 1번)
   * 날짜가 지나면 지난 알림은 보내지 않는다 (서버가 하루 종일 꺼져 있었다면 그날 알림은 생략).
   */
  async runChallenges(now = new Date()) {
    const { dateKey: today, minute } = toKstParts(now);
    const hour = Math.floor(minute / 60);
    const inputs: NotifyInput[] = [];
    const base = (challengeId: number) => ({
      category: NotificationCategory.CHALLENGE,
      referenceType: 'CHALLENGE',
      referenceId: challengeId,
      linkUrl: `/community/challenges/${challengeId}`,
    });
    const activeOnly = { where: { status: ChallengeParticipantStatus.ACTIVE }, select: { memberId: true, _count: { select: { checkIns: true } } } } as const;

    if (hour >= CHALLENGE_NOTICE_HOUR) {
      const starting = await this.prisma.challenge.findMany({
        where: { startDate: dateKeyToDbDate(today) },
        select: { id: true, title: true, targetCount: true, participants: activeOnly },
      });
      for (const c of starting) {
        for (const p of c.participants) {
          inputs.push({
            ...base(c.id),
            recipientId: p.memberId,
            type: 'CHALLENGE_STARTED',
            title: '챌린지가 오늘 시작해요',
            content: `「${c.title}」 첫 인증을 남겨 보세요. 목표는 ${c.targetCount}회예요.`,
            eventKey: `challenge:${c.id}:start`,
          });
        }
      }
      const ended = await this.prisma.challenge.findMany({
        where: { endDate: dateKeyToDbDate(addDays(today, -1)) },
        select: { id: true, title: true, targetCount: true, participants: activeOnly },
      });
      for (const c of ended) {
        for (const p of c.participants) {
          const n = p._count.checkIns;
          inputs.push({
            ...base(c.id),
            recipientId: p.memberId,
            type: 'CHALLENGE_ENDED',
            title: '챌린지가 끝났어요',
            content: `「${c.title}」 ${n}/${c.targetCount}회 인증으로 마쳤어요. ${n >= c.targetCount ? '목표 달성을 축하해요!' : '다음 도전도 응원할게요.'}`,
            eventKey: `challenge:${c.id}:end`,
          });
        }
      }
    }

    if (hour >= CHALLENGE_CHECKIN_REMIND_HOUR) {
      const day = dateKeyToDbDate(today);
      const ongoing = await this.prisma.challenge.findMany({
        where: { startDate: { lte: day }, endDate: { gte: day } },
        select: {
          id: true,
          title: true,
          participants: { where: { status: ChallengeParticipantStatus.ACTIVE, checkIns: { none: { checkInDate: day } } }, select: { memberId: true } },
        },
      });
      for (const c of ongoing) {
        for (const p of c.participants) {
          inputs.push({
            ...base(c.id),
            recipientId: p.memberId,
            type: 'CHALLENGE_CHECKIN_REMINDER',
            title: '오늘 인증을 잊지 마세요',
            content: `「${c.title}」 오늘 인증이 아직 없어요. 자정 전에 남겨 주세요.`,
            eventKey: `challenge:${c.id}:remind:${today}`,
          });
        }
      }
    }
    const created = await this.send(inputs);
    if (created) this.logger.log(`챌린지 알림 ${created}건`);
  }
}
