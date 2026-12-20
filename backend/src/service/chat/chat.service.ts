import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type BookingStatus } from '@prisma/client';
import { ChatRepository, type MessageRow, type RoomWithRelations } from '../../repository/chat/chat.repository.js';
import { RedisService } from '../redis/redis.service.js';
import { PresenceRegistry } from './presence.registry.js';
import { toKstIso } from '../../common/util/kst-time.util.js';
import { displayNickname } from '../../common/util/display-name.util.js';
import {
  ACTIVE_CHAT_BOOKING_STATUSES,
  CHAT_MESSAGE_MAX,
  CHAT_PAGE_DEFAULT,
  CHAT_SEND_LIMIT,
  CHAT_SEND_WINDOW_SECONDS,
  CLIENT_MESSAGE_ID_REGEX,
  READ_ONLY_BOOKING_STATUSES,
} from '../../config/chat.constants.js';
import type { ChatMessageQuery, ChatRoomListQuery } from '../../domain/dto/chat.dto.js';
import type {
  ChatMessagePageResponse,
  ChatMessageResponse,
  ChatReadResponse,
  ChatRoomDetailResponse,
  ChatRoomSummaryResponse,
} from '../../domain/response/chat.response.js';

const NOT_FOUND = '채팅방을 찾을 수 없어요.';

/**
 * 채팅 서비스 — REST 컨트롤러와 Socket Gateway 가 함께 쓰는 비즈니스 로직
 *
 * - 회원 id 는 항상 인증 정보(JWT)에서 받는다. 요청 본문의 회원 id 는 받지 않는다.
 * - 참여자가 아니면 방이 있어도 404 (존재 여부를 알려주지 않음)
 * - 메시지는 MySQL 저장이 끝난 뒤에만 반환 → Gateway 는 그 결과로만 emit 한다.
 * - 거래(코인 잠금·정산·반환) 로직은 여기 없다. TradeService(STEP 8) 를 그대로 쓴다.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly chatRepository: ChatRepository,
    private readonly redisService: RedisService,
    private readonly presence: PresenceRegistry,
  ) {}

  // ───────────────────────── 변환 ─────────────────────────

  toMessage(m: MessageRow, viewerId: number): ChatMessageResponse {
    return {
      id: m.id,
      roomId: m.roomId,
      type: m.type,
      senderId: m.senderId,
      content: m.content,
      // 다른 사람의 clientMessageId 는 노출하지 않는다
      clientMessageId: m.senderId === viewerId ? m.clientMessageId : null,
      systemPayload: (m.systemPayload as Record<string, unknown> | null) ?? null,
      createdAt: toKstIso(m.createdAt),
    };
  }

  private static isReadOnly(status: BookingStatus) {
    return (READ_ONLY_BOOKING_STATUSES as readonly BookingStatus[]).includes(status);
  }

  private toSummary(room: RoomWithRelations, memberId: number, unread: number, last: MessageRow | null): ChatRoomSummaryResponse {
    const b = room.booking;
    const isRequester = b.requesterId === memberId;
    const other = isRequester ? b.provider : b.requester;
    const me = room.participants.find((p) => p.memberId === memberId);
    return {
      id: room.id,
      bookingId: b.id,
      myRole: isRequester ? 'REQUESTER' : 'PROVIDER',
      counterpart: { id: other.id, nickname: displayNickname(other), profileImageUrl: other.memberProfile },
      booking: {
        id: b.id,
        status: b.status,
        talentTitle: b.talentTitle,
        startAt: toKstIso(b.startAt),
        endAt: toKstIso(b.endAt),
        requiredTimeCoin: b.requiredTimeCoin,
        meetingType: b.meetingType,
      },
      lastMessage: last ? this.toMessage(last, memberId) : null,
      unreadCount: unread,
      lastReadMessageId: me?.lastReadMessageId ?? null,
      counterpartOnline: this.presence.isOnline(other.id),
      readOnly: ChatService.isReadOnly(b.status),
    };
  }

  private async summaries(rooms: RoomWithRelations[], memberId: number) {
    const unread = await this.chatRepository.unreadByRoom(
      memberId,
      rooms.map((r) => r.id),
    );
    const lastIds = rooms.map((r) => r.lastMessageId).filter((id): id is number => id !== null);
    const lasts = new Map((await this.chatRepository.findMessagesByIds(lastIds)).map((m) => [m.id, m]));
    return rooms.map((r) => this.toSummary(r, memberId, unread.get(r.id) ?? 0, r.lastMessageId ? (lasts.get(r.lastMessageId) ?? null) : null));
  }

  // ───────────────────────── 조회 ─────────────────────────

  async listRooms(memberId: number, query: ChatRoomListQuery) {
    const where: Prisma.ChatRoomWhereInput[] = [];
    const q = query.q?.trim();
    if (q) {
      where.push({
        OR: [
          { booking: { talentTitle: { contains: q } } },
          { booking: { requesterId: { not: memberId }, requester: { memberNickname: { contains: q } } } },
          { booking: { providerId: { not: memberId }, provider: { memberNickname: { contains: q } } } },
        ],
      });
    }
    if (query.filter === 'active') where.push({ booking: { status: { in: [...ACTIVE_CHAT_BOOKING_STATUSES] } } });

    const rooms = await this.chatRepository.listRoomsForMember(memberId, { AND: where });
    const items = await this.summaries(rooms, memberId);
    return query.filter === 'unread' ? items.filter((r) => r.unreadCount > 0) : items;
  }

  /** 참여자 확인 — 아니면 404 */
  async assertRoom(roomId: number, memberId: number) {
    const room = await this.chatRepository.findRoomForMember(roomId, memberId);
    if (!room) throw new NotFoundException(NOT_FOUND);
    return room;
  }

  async roomSummary(roomId: number, memberId: number) {
    const room = await this.assertRoom(roomId, memberId);
    const [summary] = await this.summaries([room], memberId);
    return summary;
  }

  async roomDetail(roomId: number, memberId: number): Promise<ChatRoomDetailResponse> {
    const room = await this.assertRoom(roomId, memberId);
    const [summary] = await this.summaries([room], memberId);
    const other = room.participants.find((p) => p.memberId !== memberId);
    return Object.assign(summary, { counterpartLastReadMessageId: other?.lastReadMessageId ?? null });
  }

  async roomByBooking(bookingId: number, memberId: number) {
    const room = await this.chatRepository.findRoomByBookingForMember(bookingId, memberId);
    if (!room) throw new NotFoundException(NOT_FOUND);
    return this.roomDetail(room.id, memberId);
  }

  async messages(roomId: number, memberId: number, query: ChatMessageQuery): Promise<ChatMessagePageResponse> {
    await this.assertRoom(roomId, memberId);
    if (query.before !== undefined && query.after !== undefined) {
      throw new BadRequestException('before 와 after 는 함께 쓸 수 없어요.');
    }
    const limit = query.limit ?? CHAT_PAGE_DEFAULT;
    // limit+1 개를 읽어 "더 있는지"를 판단한다
    const rows = await this.chatRepository.findMessages(roomId, { before: query.before, after: query.after, take: limit + 1 });
    const hasMore = rows.length > limit;
    let items = rows;
    if (hasMore) items = query.after !== undefined ? rows.slice(0, limit) : rows.slice(1);
    return {
      items: items.map((m) => this.toMessage(m, memberId)),
      hasMoreBefore: query.after === undefined ? hasMore : false,
      hasMoreAfter: query.after !== undefined ? hasMore : false,
    };
  }

  async unreadTotal(memberId: number) {
    const map = await this.chatRepository.unreadByRoom(memberId);
    let total = 0;
    for (const n of map.values()) total += n;
    return total;
  }

  // ───────────────────────── 전송 ─────────────────────────

  /**
   * 메시지 저장
   * 1) 형식 검증  2) 참여자·읽기 전용 확인  3) 같은 clientMessageId 가 이미 저장됐으면 그 메시지를 돌려줌(재전송)
   * 4) 전송 제한  5) 저장 (DB 성공 후에만 반환)
   */
  async send(memberId: number, roomId: number, rawContent: unknown, clientMessageId: unknown) {
    if (typeof rawContent !== 'string' || typeof clientMessageId !== 'string') {
      throw new BadRequestException('메시지 형식이 올바르지 않아요.');
    }
    if (!CLIENT_MESSAGE_ID_REGEX.test(clientMessageId)) throw new BadRequestException('메시지 식별자 형식이 올바르지 않아요.');
    const content = rawContent.trim();
    if (content.length === 0) throw new BadRequestException('메시지를 입력해 주세요.');
    if (content.length > CHAT_MESSAGE_MAX) throw new BadRequestException(`메시지는 ${CHAT_MESSAGE_MAX}자까지 보낼 수 있어요.`);

    const room = await this.assertRoom(roomId, memberId);

    const existing = await this.chatRepository.findOwnMessageByClientId(memberId, clientMessageId);
    if (existing) {
      if (existing.roomId !== roomId) throw new BadRequestException('메시지 식별자가 다른 채팅방에서 이미 사용됐어요.');
      return { message: existing, duplicate: true, room };
    }

    if (ChatService.isReadOnly(room.booking.status)) {
      throw new ConflictException('종료된 거래의 채팅방이라 메시지를 보낼 수 없어요.');
    }

    const count = await this.redisService.increment(`chat:send:${memberId}`, CHAT_SEND_WINDOW_SECONDS);
    if (count > CHAT_SEND_LIMIT) {
      throw new HttpException('메시지를 너무 빠르게 보내고 있어요. 잠시 후 다시 보내 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }

    try {
      const message = await this.chatRepository.createTextMessage(roomId, memberId, content, clientMessageId);
      return { message, duplicate: false, room };
    } catch (e) {
      // 같은 clientMessageId 가 동시에 두 번 들어온 경우 → 먼저 저장된 메시지를 돌려준다
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const saved = await this.chatRepository.findOwnMessageByClientId(memberId, clientMessageId);
        if (saved && saved.roomId === roomId) return { message: saved, duplicate: true, room };
      }
      throw e;
    }
  }

  // ───────────────────────── 읽음 ─────────────────────────

  /** 마지막으로 읽은 메시지 id 를 앞으로만 이동 */
  async read(memberId: number, roomId: number, lastReadMessageId: unknown): Promise<ChatReadResponse> {
    if (typeof lastReadMessageId !== 'number' || !Number.isInteger(lastReadMessageId) || lastReadMessageId < 1) {
      throw new BadRequestException('읽은 메시지 id 가 올바르지 않아요.');
    }
    await this.assertRoom(roomId, memberId);
    if (!(await this.chatRepository.messageInRoom(roomId, lastReadMessageId))) {
      throw new BadRequestException('이 채팅방의 메시지가 아니에요.');
    }
    const changed = await this.chatRepository.moveReadForward(roomId, memberId, lastReadMessageId);
    const [participant, unread, unreadTotal] = await Promise.all([
      this.chatRepository.findParticipant(roomId, memberId),
      this.chatRepository.unreadByRoom(memberId, [roomId]),
      this.unreadTotal(memberId),
    ]);
    return {
      roomId,
      lastReadMessageId: participant?.lastReadMessageId ?? null,
      changed,
      unreadCount: unread.get(roomId) ?? 0,
      unreadTotal,
    };
  }

  // ───────────────────────── Gateway 보조 ─────────────────────────

  counterpartIds(memberId: number) {
    return this.chatRepository.counterpartIds(memberId);
  }

  roomMemberIds(roomId: number) {
    return this.chatRepository.roomMemberIds(roomId);
  }

  async roomIdOfBooking(bookingId: number) {
    return (await this.chatRepository.findRoomIdByBooking(bookingId))?.id ?? null;
  }

  async recentSystemMessages(roomId: number) {
    const rows = await this.chatRepository.recentSystemMessages(roomId);
    return rows.reverse();
  }
}
