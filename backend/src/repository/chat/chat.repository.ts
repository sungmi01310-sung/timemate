import { Injectable } from '@nestjs/common';
import { ChatMessageType, FilePurpose, FileStatus, Prisma } from '@prisma/client';
import { ChatError } from '../../type/chat.type.js';
import { FILE_REF } from '../../config/upload.constants.js';
import { PrismaService } from '../../service/prisma/prisma.service.js';

const MEMBER_BRIEF = {
  select: {
    id: true,
    memberNickname: true,
    memberProfile: true,
    memberStatus: true,
  },
} as const;

export const ROOM_INCLUDE = {
  booking: {
    select: {
      id: true,
      status: true,
      talentTitle: true,
      startAt: true,
      endAt: true,
      requiredTimeCoin: true,
      meetingType: true,
      requesterId: true,
      providerId: true,
      requester: MEMBER_BRIEF,
      provider: MEMBER_BRIEF,
    },
  },
  participants: { select: { memberId: true, lastReadMessageId: true } },
} satisfies Prisma.ChatRoomInclude;

export type RoomWithRelations = Prisma.ChatRoomGetPayload<{
  include: typeof ROOM_INCLUDE;
}>;

export const MESSAGE_SELECT = {
  id: true,
  roomId: true,
  type: true,
  senderId: true,
  content: true,
  clientMessageId: true,
  systemPayload: true,
  createdAt: true,
  // STEP 16 — 이미지 첨부 (조회 URL 은 응답 때 만들지 않고, 클라이언트가 GET /uploads/{id} 로 짧은 서명 URL 을 받는다)
  attachment: { select: { publicId: true, width: true, height: true } },
} satisfies Prisma.ChatMessageSelect;

export type MessageRow = Prisma.ChatMessageGetPayload<{
  select: typeof MESSAGE_SELECT;
}>;

/** 채팅방 행 잠금 — 같은 방의 메시지 INSERT 를 직렬화한다 (트랜잭션 안에서만 호출) */
export async function lockRoom(tx: Prisma.TransactionClient, roomId: number) {
  await tx.$queryRaw`SELECT id FROM tbl_chat_room WHERE id = ${roomId} FOR UPDATE`;
}

/**
 * 채팅 Repository — Prisma 쿼리만 담당 (학원 ChatService.saveMessage/getMessages 를 계층 분리)
 */
@Injectable()
export class ChatRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 참여자일 때만 방을 반환 (아니면 null → 호출부에서 404) */
  findRoomForMember(roomId: number, memberId: number) {
    return this.prisma.chatRoom.findFirst({
      where: { id: roomId, participants: { some: { memberId } } },
      include: ROOM_INCLUDE,
    });
  }

  findRoomByBookingForMember(bookingId: number, memberId: number) {
    return this.prisma.chatRoom.findFirst({
      where: { bookingId, participants: { some: { memberId } } },
      include: ROOM_INCLUDE,
    });
  }

  findRoomIdByBooking(bookingId: number) {
    return this.prisma.chatRoom.findUnique({
      where: { bookingId },
      select: { id: true },
    });
  }

  /** 내 채팅방 (최근 메시지순) — 검색어는 상대 닉네임·재능 제목 */
  listRoomsForMember(memberId: number, where: Prisma.ChatRoomWhereInput) {
    return this.prisma.chatRoom.findMany({
      where: { AND: [{ participants: { some: { memberId } } }, where] },
      orderBy: [
        { lastMessageAt: { sort: 'desc', nulls: 'last' } },
        { id: 'desc' },
      ],
      take: 100,
      include: ROOM_INCLUDE,
    });
  }

  findMessagesByIds(ids: number[]) {
    if (ids.length === 0) return Promise.resolve([] as MessageRow[]);
    return this.prisma.chatMessage.findMany({
      where: { id: { in: ids } },
      select: MESSAGE_SELECT,
    });
  }

  /** before: id 보다 오래된 것 (내림차순으로 limit+1), after: id 보다 새로운 것 (오름차순), 없으면 최신 */
  async findMessages(
    roomId: number,
    opts: { before?: number; after?: number; take: number },
  ) {
    if (opts.after !== undefined) {
      return this.prisma.chatMessage.findMany({
        where: { roomId, id: { gt: opts.after } },
        orderBy: { id: 'asc' },
        take: opts.take,
        select: MESSAGE_SELECT,
      });
    }
    const rows = await this.prisma.chatMessage.findMany({
      where: {
        roomId,
        ...(opts.before !== undefined ? { id: { lt: opts.before } } : {}),
      },
      orderBy: { id: 'desc' },
      take: opts.take,
      select: MESSAGE_SELECT,
    });
    return rows.reverse();
  }

  findOwnMessageByClientId(senderId: number, clientMessageId: string) {
    return this.prisma.chatMessage.findUnique({
      where: { senderId_clientMessageId: { senderId, clientMessageId } },
      select: MESSAGE_SELECT,
    });
  }

  /**
   * 메시지 저장 + 방의 마지막 메시지 갱신 (한 트랜잭션)
   * 같은 (senderId, clientMessageId) 가 동시에 두 번 들어오면 UNIQUE 위반(P2002) → 호출부에서 기존 메시지를 돌려준다.
   *
   * STEP 14 — 순서 보장: INSERT 전에 채팅방 행을 잠근다(lockRoom).
   * 같은 방의 메시지 저장이 한 줄로 서므로 "id 순서 = 커밋 순서"가 된다.
   * (잠금이 없으면 id 11 이 id 10 보다 먼저 커밋될 수 있고, 그 사이 after=10 커서 조회가 10 을 영영 놓칠 수 있다)
   */
  createTextMessage(
    roomId: number,
    senderId: number,
    content: string,
    clientMessageId: string,
    attachmentPublicId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockRoom(tx, roomId);
      // STEP 16 — 첨부: 내가 이 방에 올려 검증까지 끝난, 아직 보내지 않은 이미지만 (조건부 UPDATE → 같은 파일을 두 메시지에 쓸 수 없음)
      let attachmentId: number | null = null;
      if (attachmentPublicId) {
        const claimed = await tx.fileAsset.updateMany({
          where: {
            publicId: attachmentPublicId,
            ownerId: senderId,
            purpose: FilePurpose.CHAT,
            chatRoomId: roomId,
            status: FileStatus.VERIFIED,
            refType: null,
          },
          data: { refType: FILE_REF.CHAT_MESSAGE },
        });
        if (claimed.count !== 1) {
          throw new ChatError('ATTACHMENT_INVALID', '보낼 수 없는 이미지예요. 사진을 다시 선택해 주세요.');
        }
        attachmentId = (await tx.fileAsset.findUniqueOrThrow({ where: { publicId: attachmentPublicId }, select: { id: true } })).id;
      }
      const message = await tx.chatMessage.create({
        data: {
          roomId,
          senderId,
          type: attachmentId ? ChatMessageType.IMAGE : ChatMessageType.TEXT,
          content,
          clientMessageId,
          attachmentId,
        },
        select: MESSAGE_SELECT,
      });
      if (attachmentId) await tx.fileAsset.update({ where: { id: attachmentId }, data: { refId: message.id } });
      await tx.chatRoom.updateMany({
        where: {
          id: roomId,
          OR: [{ lastMessageId: null }, { lastMessageId: { lt: message.id } }],
        },
        data: { lastMessageId: message.id, lastMessageAt: message.createdAt },
      });
      // 내가 보낸 메시지까지는 내가 읽은 것으로 본다 (앞으로만 이동)
      await tx.chatParticipant.updateMany({
        where: {
          roomId,
          memberId: senderId,
          OR: [
            { lastReadMessageId: null },
            { lastReadMessageId: { lt: message.id } },
          ],
        },
        data: { lastReadMessageId: message.id, lastReadAt: message.createdAt },
      });
      return message;
    });
  }

  messageInRoom(roomId: number, id: number) {
    return this.prisma.chatMessage.findFirst({
      where: { id, roomId },
      select: { id: true },
    });
  }

  /** 읽음 위치를 "앞으로만" 이동 — 이미 더 뒤를 읽었으면 count=0 */
  async moveReadForward(roomId: number, memberId: number, messageId: number) {
    const { count } = await this.prisma.chatParticipant.updateMany({
      where: {
        roomId,
        memberId,
        OR: [
          { lastReadMessageId: null },
          { lastReadMessageId: { lt: messageId } },
        ],
      },
      data: { lastReadMessageId: messageId, lastReadAt: new Date() },
    });
    return count > 0;
  }

  findParticipant(roomId: number, memberId: number) {
    return this.prisma.chatParticipant.findUnique({
      where: { roomId_memberId: { roomId, memberId } },
      select: { lastReadMessageId: true },
    });
  }

  /** 방별 안 읽은 수 (내가 보내지 않은 메시지 중 lastReadMessageId 이후) */
  async unreadByRoom(memberId: number, roomIds?: number[]) {
    if (roomIds && roomIds.length === 0) return new Map<number, number>();
    const roomFilter = roomIds
      ? Prisma.sql`AND p.roomId IN (${Prisma.join(roomIds)})`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ roomId: number; cnt: bigint }[]>`
      SELECT p.roomId AS roomId, COUNT(m.id) AS cnt
      FROM tbl_chat_participant p
      JOIN tbl_chat_message m
        ON m.roomId = p.roomId
       AND m.id > COALESCE(p.lastReadMessageId, 0)
       AND (m.senderId IS NULL OR m.senderId <> p.memberId)
      WHERE p.memberId = ${memberId} ${roomFilter}
      GROUP BY p.roomId`;
    return new Map(rows.map((r) => [Number(r.roomId), Number(r.cnt)]));
  }

  /** 함께 채팅방에 있는 상대 회원 id (접속 상태 알림 대상) */
  async counterpartIds(memberId: number) {
    const rows = await this.prisma.chatParticipant.findMany({
      where: {
        memberId: { not: memberId },
        room: { participants: { some: { memberId } } },
      },
      select: { memberId: true },
      distinct: ['memberId'],
    });
    return rows.map((r) => r.memberId);
  }

  /** 거래 이벤트 직후 보낼 최근 시스템 메시지 (클라이언트는 id 로 중복 제거) */
  recentSystemMessages(roomId: number, take = 3) {
    return this.prisma.chatMessage.findMany({
      where: { roomId, type: ChatMessageType.SYSTEM },
      orderBy: { id: 'desc' },
      take,
      select: MESSAGE_SELECT,
    });
  }

  roomMemberIds(roomId: number) {
    return this.prisma.chatParticipant
      .findMany({ where: { roomId }, select: { memberId: true } })
      .then((r) => r.map((p) => p.memberId));
  }
}
