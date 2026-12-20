import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { MemberStatus, NotificationCategory, Prisma, type Notification } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationEvents } from './notification.events.js';
import { toKstIso } from '../../common/util/kst-time.util.js';
import { displayNickname } from '../../common/util/display-name.util.js';
import {
  CATEGORY_PREF,
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_PREF_KEYS,
  readNotificationPrefs,
  type NotificationPrefKey,
  type NotificationPrefs,
} from '../../config/notification.constants.js';
import type { NotificationListQuery } from '../../domain/dto/notification.dto.js';
import type { UpdateNotificationPreferencesDTO } from '../../domain/dto/notification.dto.js';
import type { NotificationPageResponse, NotificationPreferencesResponse, NotificationResponse } from '../../domain/response/notification.response.js';

/** 알림 한 건을 만들 때 넘기는 값 — 서버 코드에서만 만든다 (공개 생성 API 없음) */
export interface NotifyInput {
  recipientId: number;
  /** 알림을 일으킨 회원 (없으면 시스템) */
  actorId?: number | null;
  category: NotificationCategory;
  type: string;
  title: string;
  content: string;
  referenceType?: string;
  referenceId?: number;
  linkUrl?: string;
  /** 수신 설정 키 — 기본은 분류에 따른다 (예약 리마인더는 BOOKING 분류지만 reminder 설정을 따른다) */
  prefKey?: NotificationPrefKey;
  /** 같은 사건의 중복 생성 방지 키 — (recipientId, eventKey) UNIQUE */
  eventKey: string;
}

const ACTOR_SELECT = { id: true, memberNickname: true, memberStatus: true, memberProfile: true } as const;
type NotificationWithActor = Notification & { actor: Prisma.MemberGetPayload<{ select: typeof ACTOR_SELECT }> | null };

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * 알림 저장·조회 (STEP 11)
 *
 * - 알림은 MySQL(tbl_notification)이 원본. Socket.IO 는 저장 후 실시간 전달에만 쓴다.
 * - 회원 ID 는 토큰에서만 받고, 조회·읽음·삭제는 항상 recipientId = 나 조건으로 처리한다 (남의 알림은 404).
 * - (recipientId, eventKey) UNIQUE 로 같은 사건의 알림은 한 번만 만들어진다. 이미 있으면 조용히 건너뛴다.
 * - 알림 생성 실패는 호출한 쪽(거래·채팅·커뮤니티)에 예외를 던지지 않는다 → 완료된 거래가 되돌려지지 않는다.
 */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger('NotificationService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: NotificationEvents,
  ) {}

  // ───────────────────────── 생성 ─────────────────────────

  /**
   * 알림 1건 생성. 만들어지지 않으면 null
   * (자기 자신의 행동 · 받는 사람이 활동 회원이 아님 · 수신 꺼짐 · 이미 같은 사건 알림이 있음 · 저장 오류)
   * allowSelf: 챌린지 목표 달성처럼 본인에게 보내는 알림 (승인안 #4)
   */
  async notify(input: NotifyInput, opts: { allowSelf?: boolean } = {}): Promise<NotificationResponse | null> {
    try {
      if (!opts.allowSelf && input.actorId && input.actorId === input.recipientId) return null;

      const recipient = await this.prisma.member.findUnique({
        where: { id: input.recipientId },
        select: { memberStatus: true, preference: { select: { notificationPreferences: true } } },
      });
      if (!recipient || recipient.memberStatus !== MemberStatus.ACTIVE) return null;
      const prefKey = input.prefKey ?? CATEGORY_PREF[input.category];
      if (prefKey && !readNotificationPrefs(recipient.preference?.notificationPreferences)[prefKey]) return null;

      const created = await this.prisma.notification.create({
        data: {
          recipientId: input.recipientId,
          actorId: input.actorId ?? null,
          category: input.category,
          type: input.type,
          title: clip(input.title, 100),
          content: clip(input.content, 300),
          referenceType: input.referenceType ?? null,
          referenceId: input.referenceId ?? null,
          linkUrl: input.linkUrl ?? null,
          eventKey: input.eventKey,
        },
        include: { actor: { select: ACTOR_SELECT } },
      });
      const notification = this.toResponse(created);
      this.events.emit('created', { memberId: input.recipientId, notification, unreadCount: await this.unreadCount(input.recipientId) });
      return notification;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return null; // 이미 만든 알림
      this.logger.error(`알림 생성 실패 (${input.eventKey} → ${input.recipientId}): ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  /** 이미 만들어진 eventKey (스케줄러·동기화가 불필요한 INSERT 를 줄이는 용도) */
  async existingKeys(recipientIds: number[], eventKeys: string[]) {
    if (!recipientIds.length || !eventKeys.length) return new Set<string>();
    const rows = await this.prisma.notification.findMany({
      where: { recipientId: { in: recipientIds }, eventKey: { in: eventKeys } },
      select: { recipientId: true, eventKey: true },
    });
    return new Set(rows.map((r) => `${r.recipientId}|${r.eventKey}`));
  }

  // ───────────────────────── 조회 ─────────────────────────

  async list(memberId: number, query: NotificationListQuery): Promise<NotificationPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? NOTIFICATION_PAGE_SIZE;
    const filter = query.filter ?? 'ALL';
    const where: Prisma.NotificationWhereInput = { recipientId: memberId, deletedAt: null };
    if (filter === 'UNREAD') where.readAt = null;
    else if (filter !== 'ALL') where.category = filter;

    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { actor: { select: ACTOR_SELECT } },
      }),
      this.prisma.notification.count({ where }),
      this.unreadCount(memberId),
    ]);
    return { items: rows.map((r) => this.toResponse(r)), total, page, pageSize, totalPages: Math.ceil(total / pageSize), unreadCount };
  }

  unreadCount(memberId: number) {
    return this.prisma.notification.count({ where: { recipientId: memberId, deletedAt: null, readAt: null } });
  }

  // ───────────────────────── 읽음 · 삭제 ─────────────────────────

  private async findMine(memberId: number, id: number) {
    const row = await this.prisma.notification.findFirst({ where: { id, recipientId: memberId, deletedAt: null }, select: { id: true, readAt: true } });
    if (!row) throw new NotFoundException('알림을 찾을 수 없어요.');
    return row;
  }

  async markRead(memberId: number, id: number) {
    const row = await this.findMine(memberId, id);
    let readAt = row.readAt;
    if (!readAt) {
      readAt = new Date();
      // 이미 읽은 알림이면 시각을 바꾸지 않는다 (동시에 두 번 눌러도 한 번만)
      await this.prisma.notification.updateMany({ where: { id, recipientId: memberId, readAt: null }, data: { readAt } });
    }
    const unreadCount = await this.unreadCount(memberId);
    this.events.emit('read', { memberId, id, unreadCount });
    return { id, readAt: toKstIso(readAt), unreadCount };
  }

  async markAllRead(memberId: number) {
    const { count } = await this.prisma.notification.updateMany({
      where: { recipientId: memberId, deletedAt: null, readAt: null },
      data: { readAt: new Date() },
    });
    const unreadCount = await this.unreadCount(memberId);
    this.events.emit('readAll', { memberId, unreadCount });
    return { updated: count, unreadCount };
  }

  /** 삭제 = 숨김(deletedAt). 같은 사건의 알림이 다시 만들어지지 않도록 행은 남겨 둔다 */
  async remove(memberId: number, id: number) {
    await this.findMine(memberId, id);
    await this.prisma.notification.updateMany({ where: { id, recipientId: memberId, deletedAt: null }, data: { deletedAt: new Date() } });
    const unreadCount = await this.unreadCount(memberId);
    this.events.emit('deleted', { memberId, id, unreadCount });
    return { id, unreadCount };
  }

  // ───────────────────────── 수신 설정 (STEP 10 MemberPreference JSON 확장) ─────────────────────────

  async preferences(memberId: number): Promise<NotificationPreferencesResponse> {
    const pref = await this.prisma.memberPreference.findUnique({ where: { memberId }, select: { notificationPreferences: true } });
    return { ...readNotificationPrefs(pref?.notificationPreferences), security: true };
  }

  async updatePreferences(memberId: number, dto: UpdateNotificationPreferencesDTO): Promise<NotificationPreferencesResponse> {
    const pref = await this.prisma.memberPreference.findUnique({ where: { memberId }, select: { notificationPreferences: true } });
    const next: NotificationPrefs = readNotificationPrefs(pref?.notificationPreferences);
    for (const key of NOTIFICATION_PREF_KEYS) {
      const v = dto[key];
      if (typeof v === 'boolean') next[key] = v;
    }
    const json: Prisma.InputJsonObject = { ...next };
    await this.prisma.memberPreference.upsert({
      where: { memberId },
      create: { memberId, notificationPreferences: json },
      update: { notificationPreferences: json },
    });
    return { ...next, security: true };
  }

  // ───────────────────────── 변환 ─────────────────────────

  toResponse(n: NotificationWithActor): NotificationResponse {
    const a = n.actor;
    return {
      id: n.id,
      category: n.category,
      type: n.type,
      title: n.title,
      content: n.content,
      referenceType: n.referenceType,
      referenceId: n.referenceId,
      linkUrl: n.linkUrl,
      actor: a
        ? { id: a.id, nickname: displayNickname(a), profileImageUrl: a.memberStatus === MemberStatus.WITHDRAWN ? null : a.memberProfile }
        : null,
      read: n.readAt !== null,
      readAt: n.readAt ? toKstIso(n.readAt) : null,
      createdAt: toKstIso(n.createdAt),
    };
  }
}
