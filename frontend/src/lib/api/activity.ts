/**
 * 메인 페이지 '최근 활동' — 실제 API만 사용한다 (mock 데이터 없음).
 *
 *  - 진행 중인 거래·예정된 예약: GET /api/bookings/all (받은 + 보낸 전체, 서버가 내 것만 준다)
 *  - 최근 채팅: GET /api/chat/rooms
 *
 * 조회만 한다. 거래 상태·코인은 프론트에서 절대 변경하지 않는다.
 */
import type { BookingStatus } from "@/lib/booking/policy";
import type { ChatRoomSummary } from "@/lib/chat/types";
import { bookingApi, type Booking } from "./bookings";
import { chatApi } from "./chat";

export interface MyActivity {
  /** 진행 중인 거래 (완료·취소·거절 제외, 최근 변경 순) */
  ongoingTrades: Booking[];
  /** 예정된 예약 (확정됐고 아직 시작 전, 가까운 순) */
  upcomingBookings: Booking[];
  /** 최근 채팅 (서버 정렬 순서 그대로) */
  recentChats: ChatRoomSummary[];
}

const DONE: BookingStatus[] = ["COMPLETED", "CANCELLED", "REJECTED"];

export async function getMyActivity(): Promise<MyActivity> {
  // 서버의 ACTIVE 묶음(대기·수락·분쟁)에는 예약 확정(CONFIRMED)이 없어서 따로 받아 합친다. pageSize 최대 30.
  const [active, confirmed, rooms] = await Promise.all([
    bookingApi.list("all", { statusGroup: "ACTIVE", pageSize: 30 }),
    bookingApi.list("all", { status: "CONFIRMED", pageSize: 30 }),
    chatApi.rooms("all"),
  ]);
  const now = Date.now();
  const byId = new Map([...confirmed.items, ...active.items].map((b) => [b.id, b]));
  const ongoing = [...byId.values()].filter((b) => !DONE.includes(b.status)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const upcoming = ongoing
    .filter((b) => b.status === "CONFIRMED" && Date.parse(b.startAt) > now)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  return { ongoingTrades: ongoing, upcomingBookings: upcoming, recentChats: rooms };
}
