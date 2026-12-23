import {
  ChatMessageType,
  type BookingStatus,
  type Prisma,
} from '@prisma/client';
import { lockRoom } from './chat.repository.js';

/**
 * 시스템 메시지 작성기 — 예약 상태 이력과 "같은 트랜잭션"에서 호출한다.
 *
 * - 시스템 메시지는 서버의 상태 변경 경로(BookingRepository)에서만 만들어진다.
 *   소켓·REST 어디에도 시스템 메시지를 만드는 입력이 없으므로 회원이 위조할 수 없다.
 * - systemEventId = history:{이력 id} (UNIQUE) → 같은 이력으로 두 번 만들어지지 않는다 (백필 재실행 포함).
 * - 이력 저장이 롤백되면 시스템 메시지도 함께 롤백된다.
 * - 예약 상태는 Booking 에만 있다. 여기 저장하는 payload 는 "그 시점에 무슨 일이 있었는지" 표시용이다.
 */

const STATUS_TEXT: Record<BookingStatus, string> = {
  PENDING: '예약 신청이 도착했어요.',
  ACCEPTED:
    '제공자가 신청을 수락했어요. 신청자가 거래를 확정하면 코인이 잠겨요.',
  REJECTED: '제공자가 신청을 거절했어요.',
  CONFIRMED: '거래가 확정됐어요.',
  IN_PROGRESS: '거래가 시작됐어요.',
  COMPLETED: '거래가 완료되어 코인이 정산됐어요.',
  CANCELLED: '예약이 취소됐어요.',
  DISPUTED: '문제 신고가 접수됐어요. 정산이 보류돼요.',
};

export function systemText(
  from: BookingStatus | null,
  to: BookingStatus,
  reason: string | null,
) {
  // 같은 상태로의 이력 = 완료 확인 한쪽 (예: CONFIRMED → CONFIRMED "신청자 완료 확인")
  const base =
    from === to ? `${reason ?? '상태가 갱신됐어요'}했어요.` : STATUS_TEXT[to];
  const detail = from === to ? null : reason;
  return detail ? `${base} (${detail})` : base;
}

export interface SystemMessageInput {
  bookingId: number;
  historyId: number;
  from: BookingStatus | null;
  to: BookingStatus;
  reason: string | null;
  actorId: number;
  createdAt?: Date;
}

/** 예약의 채팅방을 보장한다 (없으면 방 + 참여자 2명 생성). 방 id 반환 */
export async function ensureRoom(
  tx: Prisma.TransactionClient,
  bookingId: number,
) {
  const existing = await tx.chatRoom.findUnique({
    where: { bookingId },
    select: { id: true },
  });
  if (existing) return existing.id;
  const b = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { requesterId: true, providerId: true, createdAt: true },
  });
  const room = await tx.chatRoom.create({
    data: {
      bookingId,
      createdAt: b.createdAt,
      participants: {
        create: [
          { memberId: b.requesterId, joinedAt: b.createdAt },
          { memberId: b.providerId, joinedAt: b.createdAt },
        ],
      },
    },
    select: { id: true },
  });
  return room.id;
}

export async function writeSystemMessage(
  tx: Prisma.TransactionClient,
  input: SystemMessageInput,
) {
  const roomId = await ensureRoom(tx, input.bookingId);
  // 일반 메시지와 같은 순서 규칙 (STEP 14) — 방 행을 잠근 뒤 INSERT
  await lockRoom(tx, roomId);
  const systemEventId = `history:${input.historyId}`;

  const dup = await tx.chatMessage.findUnique({
    where: { systemEventId },
    select: { id: true },
  });
  if (dup) return dup.id;

  const createdAt = input.createdAt ?? new Date();
  const payload: Prisma.InputJsonObject = {
    bookingId: input.bookingId,
    from: input.from,
    to: input.to,
    reason: input.reason,
    actorId: input.actorId,
  };
  const message = await tx.chatMessage.create({
    data: {
      roomId,
      senderId: null,
      type: ChatMessageType.SYSTEM,
      content: systemText(input.from, input.to, input.reason),
      systemEventId,
      systemPayload: payload,
      createdAt,
    },
    select: { id: true },
  });
  // 목록 정렬용 마지막 메시지 — 더 큰 id 일 때만 앞으로 이동
  await tx.chatRoom.updateMany({
    where: {
      id: roomId,
      OR: [{ lastMessageId: null }, { lastMessageId: { lt: message.id } }],
    },
    data: { lastMessageId: message.id, lastMessageAt: createdAt },
  });
  return message.id;
}
