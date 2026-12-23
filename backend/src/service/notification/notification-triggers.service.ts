import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { describeError } from '../../common/util/error-log.util.js';
import { BookingStatus, ChallengeParticipantStatus, NotificationCategory, StudyMemberStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationService, type NotifyInput } from './notification.service.js';
import { TradeEvents, type TradeEventName } from '../booking/trade.events.js';
import { CommunityEvents, type CommunityEventMap } from '../community/community.events.js';
import { displayNickname } from '../../common/util/display-name.util.js';
import { NOTIFICATION_SWEEP_HOURS } from '../../config/notification.constants.js';

const TRADE_EVENTS: TradeEventName[] = [
  'booking.requested',
  'booking.accepted',
  'booking.rejected',
  'trade.confirmed',
  'trade.completionRequested',
  'trade.completed',
  'trade.cancelled',
  'trade.disputed',
];

const preview = (s: string, max = 60) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

type Party = { memberNickname: string; memberStatus: Parameters<typeof displayNickname>[0]['memberStatus'] };

/**
 * 실제로 일어난 일 → 알림 (STEP 11)
 *
 * 거래·정산 로직은 여기서 다시 만들지 않는다. 기존 서비스가 커밋 후 발행하는 이벤트를 받아,
 * 이미 DB 에 저장된 사실(거래 상태 이력, 채팅 메시지, 댓글, 모임 참여 상태)을 읽어 알림만 만든다.
 *
 * - 거래: 이벤트를 받으면 그 예약의 상태 이력(BookingStatusHistory)을 읽어 이력 1행당 알림을 만든다.
 *   eventKey = history:{이력 id} → 같은 이벤트를 여러 번 처리해도(스케줄러의 유실 복구 포함) 알림은 1번만.
 * - 자기 자신의 행동은 알리지 않는다 (actorId === recipientId 이면 NotificationService 가 건너뜀).
 * - 알림 처리 중 오류는 로그만 남기고 삼킨다 → 이미 완료된 거래·메시지에 영향 없음.
 */
@Injectable()
export class NotificationTriggers implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('NotificationTriggers');
  private readonly unsubscribers: (() => void)[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly tradeEvents: TradeEvents,
    private readonly communityEvents: CommunityEvents,
  ) {}

  onModuleInit() {
    const on = this.unsubscribers;
    for (const name of TRADE_EVENTS) {
      on.push(this.tradeEvents.on(name, (p) => p.bookingId && this.safe(`trade ${name}`, () => this.syncBooking(p.bookingId!))));
    }
    on.push(this.communityEvents.on('comment.created', (e) => this.safe('comment', () => this.onComment(e))));
    on.push(this.communityEvents.on('notify.postLiked', (e) => this.safe('like', () => this.onPostLiked(e))));
    on.push(this.communityEvents.on('notify.group', (e) => this.safe('group', () => this.onGroup(e))));
    on.push(
      this.communityEvents.on('challenge.updated', (e) =>
        this.safe('challenge', async () => {
          for (const memberId of e.memberIds) await this.checkChallengeGoal(e.challengeId, memberId);
        }),
      ),
    );
  }

  onModuleDestroy() {
    for (const off of this.unsubscribers) off();
  }

  /** 알림 실패가 호출한 쪽으로 번지지 않도록 */
  private safe(label: string, fn: () => Promise<unknown>) {
    fn().catch((e: unknown) => this.logger.error(`${label}: ${describeError(e)}`));
  }

  // ───────────────────────── 거래 · 예약 ─────────────────────────

  /**
   * 예약 1건의 최근 상태 이력 → 알림 (이미 만든 이력은 건너뜀)
   * 이벤트 수신과 스케줄러 유실 복구가 같은 함수를 쓴다.
   */
  async syncBooking(bookingId: number) {
    const since = new Date(Date.now() - NOTIFICATION_SWEEP_HOURS * 3600_000);
    const b = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        requesterId: true,
        providerId: true,
        talentTitle: true,
        requiredTimeCoin: true,
        requester: { select: { memberNickname: true, memberStatus: true } },
        provider: { select: { memberNickname: true, memberStatus: true } },
        histories: {
          where: { createdAt: { gte: since } },
          orderBy: { id: 'asc' },
          select: { id: true, previousStatus: true, newStatus: true, changedById: true },
        },
      },
    });
    if (!b || !b.histories.length) return;

    // 두 번째 완료 확인과 정산은 같은 트랜잭션 → 상대에게는 "정산 완료" 1건만 (완료 확인 알림은 생략)
    const completed = b.histories.find((h) => h.newStatus === BookingStatus.COMPLETED);
    const rows = b.histories.filter(
      (h) => !(completed && h.previousStatus === BookingStatus.CONFIRMED && h.newStatus === BookingStatus.CONFIRMED && h.changedById === completed.changedById && h.id < completed.id),
    );
    const inputs = rows.flatMap((h) => this.bookingNotices(b, h));
    const done = await this.notifications.existingKeys([b.requesterId, b.providerId], [...new Set(inputs.map((i) => i.eventKey))]);
    for (const input of inputs) {
      if (done.has(`${input.recipientId}|${input.eventKey}`)) continue;
      await this.notifications.notify(input);
    }
  }

  private bookingNotices(
    b: { id: number; requesterId: number; providerId: number; talentTitle: string; requiredTimeCoin: number; requester: Party; provider: Party },
    h: { id: number; previousStatus: BookingStatus | null; newStatus: BookingStatus; changedById: number },
  ): NotifyInput[] {
    const title = `「${b.talentTitle}」`;
    const actorName = h.changedById === b.requesterId ? displayNickname(b.requester) : h.changedById === b.providerId ? displayNickname(b.provider) : '운영자';
    const base = { actorId: h.changedById, referenceType: 'BOOKING', referenceId: b.id, linkUrl: `/my/trades/${b.id}`, eventKey: `history:${h.id}` };
    const booking = (recipientId: number, type: string, t: string, content: string): NotifyInput => ({
      ...base,
      recipientId,
      category: NotificationCategory.BOOKING,
      type,
      title: t,
      content,
    });
    const others = [b.requesterId, b.providerId].filter((id) => id !== h.changedById);
    const coin = b.requiredTimeCoin;

    switch (h.newStatus) {
      case BookingStatus.PENDING:
        return [booking(b.providerId, 'BOOKING_REQUESTED', '새 재능 교환 신청이 왔어요', `${actorName}님이 ${title}을(를) 신청했어요. 수락 여부를 알려 주세요.`)];
      case BookingStatus.ACCEPTED:
        return [booking(b.requesterId, 'BOOKING_ACCEPTED', '신청이 수락됐어요', `${actorName}님이 ${title} 신청을 수락했어요. 거래를 확정하면 ${coin} TC가 잠겨요.`)];
      case BookingStatus.REJECTED:
        return [booking(b.requesterId, 'BOOKING_REJECTED', '신청이 거절됐어요', `${actorName}님이 ${title} 신청을 거절했어요. 다른 재능을 찾아보세요.`)];
      case BookingStatus.CONFIRMED:
        if (h.previousStatus === BookingStatus.CONFIRMED) {
          return others.map((id) =>
            booking(id, 'TRADE_COMPLETION_REQUESTED', '상대가 완료를 확인했어요', `${actorName}님이 ${title} 거래 완료를 확인했어요. 나도 완료 확인을 하면 정산돼요.`),
          );
        }
        return [booking(b.providerId, 'TRADE_CONFIRMED', '거래가 확정됐어요', `${actorName}님이 ${title} 거래를 확정했어요. 예약 시간에 만나요!`)];
      case BookingStatus.COMPLETED:
        return others.map((id) =>
          id === b.providerId
            ? { ...booking(id, 'TRADE_SETTLED', '정산이 완료됐어요', `${title} 거래가 끝나 ${coin} TC가 적립됐어요.`), category: NotificationCategory.COIN, linkUrl: '/my/coin/history' }
            : booking(id, 'TRADE_COMPLETED', '거래가 완료됐어요', `${title} 거래가 끝나 잠겨 있던 ${coin} TC가 정산됐어요.`),
        );
      case BookingStatus.CANCELLED:
        return others.flatMap((id) => {
          const list = [booking(id, 'TRADE_CANCELLED', '거래가 취소됐어요', `${actorName}님이 ${title} 거래를 취소했어요.`)];
          // 확정 후 취소 → 신청자에게 잠긴 코인 반환 (신청자 본인이 취소했으면 자기 알림이라 만들지 않음)
          if (h.previousStatus === BookingStatus.CONFIRMED && id === b.requesterId) {
            list.push({
              ...booking(id, 'COIN_REFUNDED', 'Time Coin이 반환됐어요', `${title} 거래가 취소되어 잠겨 있던 ${coin} TC가 돌아왔어요.`),
              category: NotificationCategory.COIN,
              linkUrl: '/my/coin/history',
              eventKey: `history:${h.id}:refund`,
            });
          }
          return list;
        });
      case BookingStatus.DISPUTED:
        return others.map((id) =>
          booking(id, 'TRADE_DISPUTED', '문제 신고가 접수됐어요', `${title} 거래에 문제 신고가 접수되어 정산이 보류돼요. 운영자 확인 후 안내드릴게요.`),
        );
      default:
        return [];
    }
  }

  // ───────────────────────── 채팅 ─────────────────────────

  /**
   * 메시지 저장 성공 후 ChatGateway 가 호출한다.
   * 받는 사람이 마지막으로 읽은 뒤의 "첫 메시지"에만 알림 1건 (eventKey = chat:{방}:after:{마지막 읽은 메시지})
   * → 연속 메시지로 알림이 쌓이지 않고, 읽은 뒤 새로 오면 다시 알린다.
   * isViewing: 그 방을 보고 있는 사람에게는 만들지 않는다.
   */
  chatMessage(roomId: number, senderId: number, content: string, isViewing: (memberId: number) => Promise<boolean>) {
    this.safe('chat', async () => {
      const room = await this.prisma.chatRoom.findUnique({
        where: { id: roomId },
        select: {
          participants: { select: { memberId: true, lastReadMessageId: true } },
          booking: { select: { talentTitle: true } },
        },
      });
      if (!room) return;
      const sender = await this.prisma.member.findUnique({ where: { id: senderId }, select: { memberNickname: true, memberStatus: true } });
      if (!sender) return;
      for (const p of room.participants) {
        if (p.memberId === senderId) continue;
        if (await isViewing(p.memberId)) continue;
        await this.notifications.notify({
          recipientId: p.memberId,
          actorId: senderId,
          category: NotificationCategory.CHAT,
          type: 'CHAT_MESSAGE',
          title: `${displayNickname(sender)}님의 새 메시지`,
          content: `「${room.booking.talentTitle}」 · ${preview(content)}`,
          referenceType: 'CHAT_ROOM',
          referenceId: roomId,
          linkUrl: `/chat/${roomId}`,
          eventKey: `chat:${roomId}:after:${p.lastReadMessageId ?? 0}`,
        });
      }
    });
  }

  // ───────────────────────── 커뮤니티 ─────────────────────────

  private async onComment(e: CommunityEventMap['comment.created']) {
    const authorId = e.comment.author?.id;
    if (!authorId) return;
    const post = await this.prisma.post.findUnique({ where: { id: e.postId }, select: { authorId: true, title: true, deletedAt: true } });
    if (!post || post.deletedAt) return;
    const author = await this.prisma.member.findUnique({ where: { id: authorId }, select: { memberNickname: true, memberStatus: true } });
    const name = author ? displayNickname(author) : '회원';
    const text = preview(e.comment.content ?? '');
    const base = {
      actorId: authorId,
      category: NotificationCategory.COMMUNITY,
      referenceType: 'POST',
      referenceId: e.postId,
      linkUrl: `/community/${e.postId}`,
      eventKey: `comment:${e.comment.id}`,
    };
    // 답글이면 원댓글 작성자에게 먼저 (글쓴이와 같은 사람이면 같은 eventKey 라 1건만)
    if (e.comment.parentId) {
      const parent = await this.prisma.comment.findUnique({ where: { id: e.comment.parentId }, select: { authorId: true } });
      if (parent) {
        await this.notifications.notify({ ...base, recipientId: parent.authorId, type: 'COMMENT_REPLY', title: '내 댓글에 답글이 달렸어요', content: `${name}: ${text}` });
      }
    }
    await this.notifications.notify({
      ...base,
      recipientId: post.authorId,
      type: 'POST_COMMENT',
      title: '내 글에 댓글이 달렸어요',
      content: `「${preview(post.title, 30)}」 ${name}: ${text}`,
    });
  }

  private async onPostLiked(e: CommunityEventMap['notify.postLiked']) {
    const post = await this.prisma.post.findUnique({ where: { id: e.postId }, select: { authorId: true, title: true, deletedAt: true } });
    if (!post || post.deletedAt) return;
    const liker = await this.prisma.member.findUnique({ where: { id: e.likerId }, select: { memberNickname: true, memberStatus: true } });
    await this.notifications.notify({
      recipientId: post.authorId,
      actorId: e.likerId,
      category: NotificationCategory.COMMUNITY,
      type: 'POST_LIKED',
      title: '내 글을 좋아해요',
      content: `${liker ? displayNickname(liker) : '회원'}님이 「${preview(post.title, 40)}」 글을 좋아해요.`,
      referenceType: 'POST',
      referenceId: e.postId,
      linkUrl: `/community/${e.postId}`,
      eventKey: `like:${e.postId}:${e.likerId}`, // 좋아요 취소 후 다시 눌러도 1번만
    });
  }

  private async onGroup(e: CommunityEventMap['notify.group']) {
    const g = await this.prisma.studyGroup.findUnique({ where: { id: e.groupId }, select: { ownerId: true, title: true } });
    if (!g) return;
    const base = { actorId: e.actorId, category: NotificationCategory.COMMUNITY, referenceType: 'GROUP', referenceId: e.groupId, linkUrl: `/community/groups/${e.groupId}` };
    const groupTitle = `「${preview(g.title, 40)}」`;

    if (e.action === 'close' || e.action === 'complete') {
      const closed = e.action === 'close';
      for (const id of new Set(e.memberIds ?? [])) {
        await this.notifications.notify({
          ...base,
          recipientId: id,
          type: closed ? 'GROUP_CLOSED' : 'GROUP_COMPLETED',
          title: closed ? '모임 모집이 마감됐어요' : '모임이 종료됐어요',
          content: closed ? `${groupTitle} 모임의 모집이 마감됐어요.` : `${groupTitle} 모임이 종료됐어요. 함께해 주셔서 고마워요!`,
          eventKey: `group:${e.groupId}:${e.action}`,
        });
      }
      return;
    }

    if (!e.targetId) return;
    // 참여 상태 행의 현재 상태·변경 시각으로 키를 만든다 → 같은 처리는 1번, 나갔다가 다시 신청하면 새 알림
    const m = await this.prisma.studyGroupMember.findUnique({
      where: { groupId_memberId: { groupId: e.groupId, memberId: e.targetId } },
      select: { id: true, status: true, updatedAt: true, member: { select: { memberNickname: true, memberStatus: true } } },
    });
    if (!m) return;
    const eventKey = `group-member:${m.id}:${m.status}:${m.updatedAt.getTime()}`;
    const name = displayNickname(m.member);

    if (e.action === 'join') {
      const pending = m.status === StudyMemberStatus.PENDING;
      if (!pending && m.status !== StudyMemberStatus.APPROVED) return;
      await this.notifications.notify({
        ...base,
        recipientId: g.ownerId,
        type: pending ? 'GROUP_JOIN_REQUESTED' : 'GROUP_JOINED',
        title: pending ? '새 참여 신청이 왔어요' : '새 멤버가 참여했어요',
        content: pending ? `${name}님이 ${groupTitle} 모임에 참여를 신청했어요.` : `${name}님이 ${groupTitle} 모임에 참여했어요.`,
        eventKey,
      });
      return;
    }
    const approved = e.action === 'approve';
    if (m.status !== (approved ? StudyMemberStatus.APPROVED : StudyMemberStatus.REJECTED)) return;
    await this.notifications.notify({
      ...base,
      recipientId: e.targetId,
      type: approved ? 'GROUP_APPROVED' : 'GROUP_REJECTED',
      title: approved ? '모임 참여가 승인됐어요' : '모임 참여 신청이 거절됐어요',
      content: approved ? `${groupTitle} 모임에 함께하게 됐어요.` : `${groupTitle} 모임 참여 신청이 거절됐어요.`,
      eventKey,
    });
  }

  // ───────────────────────── 챌린지 목표 달성 (본인 알림 — 승인안 #4) ─────────────────────────

  async checkChallengeGoal(challengeId: number, memberId: number) {
    const p = await this.prisma.challengeParticipant.findUnique({
      where: { challengeId_memberId: { challengeId, memberId } },
      select: { id: true, status: true, challenge: { select: { title: true, targetCount: true } }, _count: { select: { checkIns: true } } },
    });
    if (!p || p.status !== ChallengeParticipantStatus.ACTIVE) return;
    if (p._count.checkIns < p.challenge.targetCount) return;
    await this.notifications.notify(
      {
        recipientId: memberId,
        actorId: memberId,
        category: NotificationCategory.CHALLENGE,
        type: 'CHALLENGE_GOAL',
        title: '챌린지 목표를 달성했어요!',
        content: `「${preview(p.challenge.title, 40)}」 목표 ${p.challenge.targetCount}회 인증을 모두 채웠어요. 멋져요!`,
        referenceType: 'CHALLENGE',
        referenceId: challengeId,
        linkUrl: `/community/challenges/${challengeId}`,
        eventKey: `challenge:${challengeId}:goal`,
      },
      { allowSelf: true },
    );
  }

  // ───────────────────────── 계정 보안 (끌 수 없음) ─────────────────────────

  securityAlert(memberId: number, kind: 'PASSWORD_CHANGED' | 'OTHER_DEVICES_SIGNED_OUT') {
    const changed = kind === 'PASSWORD_CHANGED';
    this.safe('security', () =>
      this.notifications.notify({
        recipientId: memberId,
        category: NotificationCategory.SYSTEM,
        type: kind,
        title: changed ? '비밀번호가 변경됐어요' : '다른 기기에서 로그아웃했어요',
        content: changed
          ? '비밀번호가 변경되어 다른 기기의 로그인이 해제됐어요. 직접 변경하지 않았다면 바로 비밀번호를 바꿔 주세요.'
          : '이 기기를 제외한 모든 기기의 로그인을 해제했어요. 직접 한 일이 아니라면 비밀번호를 바꿔 주세요.',
        linkUrl: '/my/settings',
        eventKey: `security:${kind}:${Date.now()}`,
      }),
    );
  }
}
