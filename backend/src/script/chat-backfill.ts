/**
 * 기존 예약 채팅방 백필 — `npm run chat:backfill`
 *
 * STEP 7 이전에 만들어진 예약에 채팅방(참여자 2명)을 만들고,
 * 예약 상태 이력(BookingStatusHistory)마다 시스템 메시지를 1개씩 만든다.
 * - 예약마다 별도 트랜잭션: 한 건이 실패해도 다른 예약 처리에는 영향 없음
 * - 멱등: ChatRoom.bookingId UNIQUE, ChatMessage.systemEventId(history:{id}) UNIQUE
 *   → 여러 번 실행해도 방·메시지가 중복 생성되지 않는다
 * - 데이터를 삭제·초기화하지 않는다. 채팅 행을 "추가"만 한다. 예약·코인 데이터는 읽기만 한다.
 */
import { PrismaService } from '../service/prisma/prisma.service.js';
import { ensureRoom, writeSystemMessage } from '../repository/chat/chat-system.writer.js';

const prisma = new PrismaService();

async function main() {
  const bookings = await prisma.booking.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  let newRooms = 0;
  let newMessages = 0;
  for (const { id } of bookings) {
    const result = await prisma.$transaction(async (tx) => {
      const had = await tx.chatRoom.findUnique({ where: { bookingId: id }, select: { id: true } });
      const roomId = await ensureRoom(tx, id);
      const before = await tx.chatMessage.count({ where: { roomId } });
      const histories = await tx.bookingStatusHistory.findMany({ where: { bookingId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      for (const h of histories) {
        await writeSystemMessage(tx, {
          bookingId: id,
          historyId: h.id,
          from: h.previousStatus,
          to: h.newStatus,
          reason: h.reason,
          actorId: h.changedById,
          createdAt: h.createdAt,
        });
      }
      const after = await tx.chatMessage.count({ where: { roomId } });
      return { created: !had, added: after - before };
    });
    if (result.created) newRooms += 1;
    newMessages += result.added;
  }
  console.log(`[chat:backfill] 예약 ${bookings.length}건 · 새 채팅방 ${newRooms}개 · 새 시스템 메시지 ${newMessages}개`);
}

main()
  .catch((e: unknown) => {
    console.error('[chat:backfill] 실패', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
