/**
 * STEP 14 실시간 통신 E2E — 실제 서버 2대(4002·4003) + 테스트 DB + 테스트 Redis + 실제 socket.io-client
 * 실행: npm run build && npx vitest run --config vitest.config.e2e.ts test/socket
 *
 * A = 제공자, B = 신청자 (같은 채팅방), C = 참여자가 아닌 회원
 */
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import type { Socket } from 'socket.io-client';
import {
  api,
  cid,
  collect,
  connect,
  connected,
  createBookingRoom,
  createUser,
  emit,
  login,
  once,
  sleep,
  startServer,
  testDatabaseUrl,
  waitConnect,
  type ServerHandle,
  type TestUser,
} from './harness.js';

type Msg = { id: number; roomId: number; senderId: number | null; content: string; clientMessageId: string | null; type: string };

vi.setConfig({ testTimeout: 30_000, hookTimeout: 120_000 });

const prisma = new PrismaClient({ datasourceUrl: testDatabaseUrl() });
let S1: ServerHandle;
let S2: ServerHandle;
let A: TestUser;
let B: TestUser;
let C: TestUser;
let R: number;
let BK: number;
const sockets: Socket[] = [];
const track = <T extends Socket>(s: T) => (sockets.push(s), s);
const redisTest = (...args: string[]) => execFileSync('docker', ['exec', 'timemate-redis-test', 'redis-cli', ...args]).toString().trim();

const countByCid = (clientMessageId: string) => prisma.chatMessage.count({ where: { clientMessageId } });
const messagesAfter = async (server: ServerHandle, user: TestUser, roomId: number, after: number) => {
  const r = await api<{ items: Msg[] }>(server, 'GET', `/chat/rooms/${roomId}/messages?after=${after}&limit=50`, user.cookie);
  return r.body!.data!.items;
};
const lastId = async (roomId: number) => (await prisma.chatMessage.findFirst({ where: { roomId }, orderBy: { id: 'desc' }, select: { id: true } }))?.id ?? 0;

beforeAll(async () => {
  [S1, S2] = await Promise.all([startServer(4002), startServer(4003)]);
  A = await createUser(S1, 'sa');
  B = await createUser(S1, 'sb');
  C = await createUser(S1, 'sc');
  ({ bookingId: BK, roomId: R } = await createBookingRoom(S1, A, B));
}, 90_000);

afterAll(async () => {
  for (const s of sockets) s.close();
  await Promise.all([S1?.stop(), S2?.stop()]);
  await prisma.$disconnect();
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.close();
});

describe('1. 연결 인증 (Handshake)', () => {
  it('쿠키 없음 → UNAUTHENTICATED 로 거절', async () => {
    expect(await waitConnect(track(connect(S1, null)))).toMatchObject({ ok: false, code: 'UNAUTHENTICATED' });
  });
  it('위조 JWT → 거절 (AUTH_EXPIRED: refresh 1회 후 재시도 유도)', async () => {
    expect(await waitConnect(track(connect(S1, 'accessToken=eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.forged')))).toMatchObject({ ok: false, code: 'AUTH_EXPIRED' });
  });
  it('허용되지 않은 Origin → 거절 (CORS 와 별개로 handshake 에서 확인)', async () => {
    expect((await waitConnect(track(connect(S1, A.cookie, { origin: 'http://evil.example' })))).ok).toBe(false);
    expect((await waitConnect(track(connect(S1, A.cookie, { origin: null })))).ok).toBe(false);
  });
  it('로그인 회원은 두 서버 어디로든 연결', async () => {
    expect((await waitConnect(track(connect(S1, A.cookie)))).ok).toBe(true);
    expect((await waitConnect(track(connect(S2, A.cookie)))).ok).toBe(true);
  });
});

describe('2. 채팅방 권한', () => {
  it('참여자가 아닌 C 의 입장·입력중·전송·읽음 → NOT_FOUND, 메시지 조회 404', async () => {
    const c = track(await connected(S2, C.cookie));
    expect(await emit(c, 'chat:join', { roomId: R })).toMatchObject({ ok: false, code: 'NOT_FOUND', retryable: false });
    expect(await emit(c, 'message:send', { roomId: R, content: '침입', clientMessageId: cid('c') })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await emit(c, 'message:read', { roomId: R, lastReadMessageId: 1 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await emit(c, 'typing:start', { roomId: R })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect((await api(S1, 'GET', `/chat/rooms/${R}/messages`, C.cookie)).status).toBe(404);
  });
  it('방 이름 문자열·잘못된 형식 → VALIDATION (임의의 room 이름으로 입장 불가)', async () => {
    const c = track(await connected(S1, C.cookie));
    expect(await emit(c, 'chat:join', { roomId: `chat:${R}` })).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(await emit(c, 'chat:join', null)).toMatchObject({ ok: false, code: 'VALIDATION' });
  });
});

describe('3. 실시간 메시지 (서버 간) · DB 저장 · ACK', () => {
  it('A(서버1) 전송 → B(서버2) 수신, C 미수신, DB 정확히 1건, senderId 위조 무시', async () => {
    const a = track(await connected(S1, A.cookie));
    const b = track(await connected(S2, B.cookie));
    const c = track(await connected(S2, C.cookie));
    expect((await emit(a, 'chat:join', { roomId: R })).ok).toBe(true);
    expect((await emit(b, 'chat:join', { roomId: R })).ok).toBe(true);
    const cGot = collect(c, 'message:new');
    const id = cid('a1');
    const bWait = once<Msg>(b, 'message:new', 3000, (m) => m.content === '안녕하세요 B');
    const ack = await emit<{ message: Msg; duplicate: boolean }>(a, 'message:send', { roomId: R, content: '  안녕하세요 B  ', clientMessageId: id, senderId: C.id, type: 'SYSTEM' });
    expect(ack).toMatchObject({ ok: true, data: { duplicate: false, message: { senderId: A.id, content: '안녕하세요 B', clientMessageId: id, type: 'TEXT' } } });
    const got = await bWait;
    expect(got).toMatchObject({ senderId: A.id, clientMessageId: null }); // 상대에게는 clientMessageId 를 보이지 않음
    await sleep(500);
    expect(cGot.items).toHaveLength(0);
    expect(await countByCid(id)).toBe(1);
    const row = await prisma.chatMessage.findFirst({ where: { clientMessageId: id } });
    expect(row?.senderId).toBe(A.id);
    expect(row?.type).toBe('TEXT');
  });

  it('같은 clientMessageId 재전송(ACK 유실 가정) → duplicate, 저장 1건', async () => {
    const a = track(await connected(S1, A.cookie));
    const id = cid('dup');
    const first = await emit<{ message: Msg }>(a, 'message:send', { roomId: R, content: '한 번만', clientMessageId: id });
    const again = await emit<{ message: Msg; duplicate: boolean }>(a, 'message:send', { roomId: R, content: '한 번만', clientMessageId: id });
    expect(again).toMatchObject({ ok: true, data: { duplicate: true } });
    expect(first.ok && again.ok && first.data.message.id === again.data.message.id).toBe(true);
    expect(await countByCid(id)).toBe(1);
  });

  it('같은 clientMessageId 동시 5회 (서로 다른 두 서버로) → 저장 1건, 모두 같은 메시지 id', async () => {
    const a1 = track(await connected(S1, A.cookie));
    const a2 = track(await connected(S2, A.cookie));
    const id = cid('race');
    const acks = await Promise.all([a1, a2, a1, a2, a1].map((s) => emit<{ message: Msg; duplicate: boolean }>(s, 'message:send', { roomId: R, content: '동시 전송', clientMessageId: id })));
    expect(acks.every((x) => x.ok)).toBe(true);
    const ids = new Set(acks.map((x) => (x.ok ? x.data.message.id : 0)));
    expect(ids.size).toBe(1);
    expect(acks.filter((x) => x.ok && !x.data.duplicate)).toHaveLength(1);
    expect(await countByCid(id)).toBe(1);
  });

  it('같은 clientMessageId 에 다른 내용 → MESSAGE_CONFLICT (재시도 불가), 저장 변화 없음', async () => {
    const a = track(await connected(S1, A.cookie));
    const id = cid('conf');
    await emit(a, 'message:send', { roomId: R, content: '원래 내용', clientMessageId: id });
    expect(await emit(a, 'message:send', { roomId: R, content: '바뀐 내용', clientMessageId: id })).toMatchObject({ ok: false, code: 'MESSAGE_CONFLICT', retryable: false });
    expect(await prisma.chatMessage.findMany({ where: { clientMessageId: id }, select: { content: true } })).toEqual([{ content: '원래 내용' }]);
  });
});

describe('4. 재연결·누락 복구 · 읽음', () => {
  it('B 연결 끊김 중 A 가 보낸 3건 → B 재연결 후 after 커서로 순서대로 복구, 중복 없음', async () => {
    await sleep(10_500); // 앞 테스트의 전송 횟수 제한 창(10초) 비우기
    const a = track(await connected(S1, A.cookie));
    let b = track(await connected(S2, B.cookie));
    await emit(b, 'chat:join', { roomId: R });
    const before = await lastId(R);
    b.disconnect();
    const sent: number[] = [];
    for (let i = 1; i <= 3; i++) {
      const r = await emit<{ message: Msg }>(a, 'message:send', { roomId: R, content: `오프라인 중 ${i}`, clientMessageId: cid(`off${i}`) });
      if (r.ok) sent.push(r.data.message.id);
    }
    b = track(await connected(S2, B.cookie));
    expect((await emit(b, 'chat:join', { roomId: R })).ok).toBe(true);
    const live = collect<Msg>(b, 'message:new');
    const recovered = await messagesAfter(S2, B, R, before);
    const merged = new Map<number, Msg>();
    for (const m of [...recovered, ...live.items]) merged.set(m.id, m);
    expect([...merged.keys()].filter((x) => sent.includes(x))).toEqual(sent);
    expect(recovered.map((m) => m.id)).toEqual(recovered.map((m) => m.id).sort((x, y) => x - y));
  });

  it('B 읽음 → A(다른 서버)에 message:read, DB 저장, 과거 위치로 되돌리기 무시', async () => {
    const a = track(await connected(S1, A.cookie));
    const b = track(await connected(S2, B.cookie));
    await emit(a, 'chat:join', { roomId: R });
    await emit(b, 'chat:join', { roomId: R });
    const last = await lastId(R);
    const aWait = once<{ memberId: number; lastReadMessageId: number }>(a, 'message:read', 3000, (e) => e.memberId === B.id);
    const r = await emit<{ lastReadMessageId: number; unreadTotal: number }>(b, 'message:read', { roomId: R, lastReadMessageId: last });
    expect(r).toMatchObject({ ok: true, data: { lastReadMessageId: last } });
    expect(await aWait).toMatchObject({ memberId: B.id, lastReadMessageId: last });
    const p = await prisma.chatParticipant.findFirst({ where: { roomId: R, memberId: B.id } });
    expect(p?.lastReadMessageId).toBe(last);
    const aLate = collect(a, 'message:read');
    const old = await emit<{ lastReadMessageId: number }>(b, 'message:read', { roomId: R, lastReadMessageId: last - 2 });
    expect(old).toMatchObject({ ok: true, data: { lastReadMessageId: last } }); // 뒤로 가지 않음
    await sleep(400);
    expect(aLate.items).toHaveLength(0);
  });
});

describe('5. 입력 중 · 접속 상태 (다중 탭·다중 서버)', () => {
  it('B 입력 중 → A 표시, B 연결이 끊기면 서버가 바로 해제 알림', async () => {
    const a = track(await connected(S1, A.cookie));
    const b = track(await connected(S2, B.cookie));
    await emit(a, 'chat:join', { roomId: R });
    await emit(b, 'chat:join', { roomId: R });
    const on = once<{ typing: boolean }>(a, 'typing:updated', 3000, (e) => e.typing);
    b.emit('typing:start', { roomId: R });
    expect(await on).toMatchObject({ typing: true });
    const off = once<{ typing: boolean; memberId: number }>(a, 'typing:updated', 3000, (e) => !e.typing && e.memberId === B.id);
    b.disconnect();
    expect(await off).not.toBeNull();
  });

  it('A 탭 2개(서버1·서버2): 하나 닫아도 온라인, 모두 닫으면 B 에게 오프라인 + 마지막 접속 시각', async () => {
    await sleep(300);
    const b = track(await connected(S1, B.cookie));
    const presence = collect<{ memberId: number; online: boolean; lastSeenAt?: string | null }>(b, 'presence:updated');
    const t1 = track(await connected(S1, A.cookie));
    const t2 = track(await connected(S2, A.cookie));
    await sleep(400);
    t1.disconnect();
    await sleep(600);
    expect(presence.items.filter((e) => e.memberId === A.id && !e.online)).toHaveLength(0);
    const detail = await api<{ counterpartOnline: boolean }>(S1, 'GET', `/chat/rooms/${R}`, B.cookie);
    expect(detail.body!.data!.counterpartOnline).toBe(true);
    const offline = once<{ memberId: number; online: boolean; lastSeenAt: string }>(b, 'presence:updated', 3000, (e) => e.memberId === A.id && !e.online);
    t2.disconnect();
    const ev = await offline;
    expect(ev?.lastSeenAt).toMatch(/\+09:00$/);
    const after = await api<{ counterpartOnline: boolean; counterpartLastSeenAt: string | null }>(S2, 'GET', `/chat/rooms/${R}`, B.cookie);
    expect(after.body!.data).toMatchObject({ counterpartOnline: false });
    expect(after.body!.data!.counterpartLastSeenAt).not.toBeNull();
  });
});

describe('6. 순서 보장 (동시 커밋에서 커서 누락 없음)', () => {
  it('A·B 가 두 서버에서 동시에 20건 전송하는 동안 after 커서로 계속 따라가도 누락·역순 없음', async () => {
    await sleep(10_500);
    const a = track(await connected(S1, A.cookie));
    const b = track(await connected(S2, B.cookie));
    const start = await lastId(R);
    const seen: number[] = [];
    let cursor = start;
    let polling = true;
    const poller = (async () => {
      while (polling) {
        const items = await messagesAfter(S1, A, R, cursor);
        for (const m of items) seen.push(m.id);
        if (items.length) cursor = items[items.length - 1].id;
        await sleep(5);
      }
    })();
    const sends = [];
    for (let i = 0; i < 10; i++) {
      sends.push(emit(a, 'message:send', { roomId: R, content: `A동시${i}`, clientMessageId: cid(`pa${i}`) }));
      sends.push(emit(b, 'message:send', { roomId: R, content: `B동시${i}`, clientMessageId: cid(`pb${i}`) }));
    }
    const acks = await Promise.all(sends);
    await sleep(300);
    polling = false;
    await poller;
    for (const m of await messagesAfter(S1, A, R, cursor)) seen.push(m.id);
    const db = (await prisma.chatMessage.findMany({ where: { roomId: R, id: { gt: start } }, select: { id: true }, orderBy: { id: 'asc' } })).map((m) => m.id);
    expect(acks.filter((x) => x.ok)).toHaveLength(20);
    expect(seen).toEqual(db); // 커서로 본 순서 = DB 순서, 빠진 것 없음
  });

  it('10초에 10건 초과 → RATE_LIMITED (재시도 가능), 저장 안 됨', async () => {
    const a = track(await connected(S1, A.cookie));
    const id = cid('rl');
    expect(await emit(a, 'message:send', { roomId: R, content: '초과', clientMessageId: id })).toMatchObject({ ok: false, code: 'RATE_LIMITED', retryable: true });
    expect(await countByCid(id)).toBe(0);
  });
});

describe('7. 입력값 · 빈도 · 접속 수 제한', () => {
  it('1001자 → MESSAGE_TOO_LONG, 숫자 content → VALIDATION, 64KB 페이로드 → 서버가 연결 종료', async () => {
    const c = track(await connected(S1, B.cookie));
    expect(await emit(c, 'message:send', { roomId: R, content: 'a'.repeat(1001), clientMessageId: cid('long') })).toMatchObject({ ok: false, code: 'MESSAGE_TOO_LONG', retryable: false });
    expect(await emit(c, 'message:send', { roomId: R, content: 123, clientMessageId: cid('num') })).toMatchObject({ ok: false, code: 'VALIDATION' });
    const closed = once(c, 'disconnect', 3000);
    c.emit('message:send', { roomId: R, content: 'x'.repeat(64 * 1024), clientMessageId: cid('huge') });
    expect(await closed).not.toBeNull();
  });

  it('연결 하나가 10초에 60건 넘게 요청 → RATE_LIMITED', async () => {
    const c = track(await connected(S1, C.cookie));
    const acks = await Promise.all(Array.from({ length: 70 }, () => emit(c, 'chat:join', { roomId: 999999 })));
    expect(acks.filter((x) => !x.ok && x.code === 'RATE_LIMITED').length).toBeGreaterThanOrEqual(10);
  });

  it('회원 1명 동시 연결 10개 초과 → 11번째 거절 (두 서버 합산)', async () => {
    const opened: Socket[] = [];
    for (let i = 0; i < 10; i++) opened.push(track(await connected(i % 2 ? S2 : S1, C.cookie)));
    const r = await waitConnect(track(connect(S1, C.cookie)));
    expect(r).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
    opened[0].disconnect();
    await sleep(300);
    expect((await waitConnect(track(connect(S2, C.cookie)))).ok).toBe(true);
  });
});

describe('8. 예약 · 거래 · Time Coin · 알림 실시간 (서버 간)', () => {
  it('A 가 서버1에서 수락 → B(서버2)에 trade:updated + 시스템 메시지, C 는 없음', async () => {
    const b = track(await connected(S2, B.cookie));
    const c = track(await connected(S2, C.cookie));
    await emit(b, 'chat:join', { roomId: R });
    const cTrade = collect(c, 'trade:updated');
    const trade = once<{ bookingId: number; event: string }>(b, 'trade:updated', 4000, (e) => e.bookingId === BK);
    const sys = once<Msg>(b, 'message:new', 4000, (m) => m.type === 'SYSTEM');
    expect((await api(S1, 'PATCH', `/bookings/${BK}/accept`, A.cookie)).status).toBe(200);
    expect(await trade).toMatchObject({ event: 'booking.accepted' });
    expect((await sys)?.senderId).toBeNull();
    await sleep(300);
    expect(cTrade.items).toHaveLength(0);
  });

  it('B 가 서버2에서 확정(코인 LOCK) → B 개인 방에 wallet:updated(잔액 숫자 없음), A 에 trade.confirmed', async () => {
    const a = track(await connected(S1, A.cookie));
    const b = track(await connected(S1, B.cookie));
    const c = track(await connected(S2, C.cookie));
    const cWallet = collect(c, 'wallet:updated');
    const wallet = once<Record<string, unknown>>(b, 'wallet:updated', 4000);
    const trade = once<{ event: string }>(a, 'trade:updated', 4000, (e) => e.event === 'trade.confirmed');
    const before = await api<{ availableBalance: number; lockedBalance: number }>(S1, 'GET', '/wallet/me', B.cookie);
    expect((await api(S2, 'POST', `/bookings/${BK}/confirm`, B.cookie)).status).toBe(200);
    const w = await wallet;
    expect(w).toMatchObject({ reason: 'trade', bookingId: BK });
    expect(Object.keys(w ?? {})).not.toContain('balance');
    expect(await trade).not.toBeNull();
    const after = await api<{ availableBalance: number; lockedBalance: number }>(S1, 'GET', '/wallet/me', B.cookie);
    expect({ s: after.status, m: after.body?.message }).toMatchObject({ s: 200 });
    expect(after.body!.data!.lockedBalance).toBeGreaterThan(before.body!.data!.lockedBalance); // 실제 잔액은 REST(서버 계산)로 확인
    await sleep(300);
    expect(cWallet.items).toHaveLength(0);
  });

  it('채팅방을 보고 있지 않은 B(서버2)에게 새 메시지 알림(notification:new, DB 저장)', async () => {
    await sleep(10_500);
    const a = track(await connected(S1, A.cookie));
    const b = track(await connected(S2, B.cookie));
    await api(S2, 'POST', `/chat/rooms/${R}/read`, B.cookie, { lastReadMessageId: await lastId(R) }); // 알림 키(마지막 읽음 이후 첫 메시지)를 새로 만들기
    const noti = once<{ notification: { id: number }; unreadCount: number }>(b, 'notification:new', 5000);
    await emit(a, 'message:send', { roomId: R, content: '알림 테스트', clientMessageId: cid('noti') });
    const n = await noti;
    expect(n?.notification.id).toBeGreaterThan(0);
    expect(await prisma.notification.count({ where: { id: n!.notification.id, recipientId: B.id } })).toBe(1);
  });
});

describe('9. 세션 · 토큰', () => {
  it('B 가 서버1에서 로그아웃 → 서버2에 붙은 B 소켓 종료', async () => {
    const b2 = await login(S1, B.email);
    const s = track(await connected(S2, b2.cookie));
    const closed = once(s, 'disconnect', 4000);
    const err = once<{ code: string }>(s, 'chat:error', 4000);
    expect((await api(S1, 'POST', '/auth/logout', b2.cookie)).status).toBeLessThan(300);
    expect(await err).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await closed).not.toBeNull();
    expect((await waitConnect(track(connect(S2, b2.cookie)))).ok).toBe(false); // 로그아웃된 토큰으로 재연결 불가
  });

  it('연결 이후 Access Token 만료 → 이벤트에 AUTH_EXPIRED + 연결 종료, refresh 후 재연결', async () => {
    const S3 = await startServer(4004, { JWT_ACCESS_EXPIRES_IN: '3s' });
    try {
      const u = await login(S3, C.email);
      const s = track(await connected(S3, u.cookie));
      await sleep(4200);
      const closed = once(s, 'disconnect', 3000);
      expect(await emit(s, 'chat:join', { roomId: R })).toMatchObject({ ok: false, code: 'AUTH_EXPIRED', retryable: true });
      expect(await closed).not.toBeNull();
      const refreshed = await api(S3, 'POST', '/auth/refresh', u.cookie);
      expect(refreshed.status).toBeLessThan(300);
      const cookie = [u.cookie.split('; ').filter((c) => !c.startsWith('accessToken=')).join('; '), refreshed.cookie].filter(Boolean).join('; ');
      expect((await waitConnect(track(connect(S3, cookie)))).ok).toBe(true);
    } finally {
      await S3.stop();
    }
  }, 30_000);
});

describe('10. 장애 · 복구', () => {
  it('서버2 재시작: 끊긴 동안 보낸 메시지를 재연결 후 DB 기준으로 복구', async () => {
    B = await login(S1, B.email);
    const a = track(await connected(S1, A.cookie));
    const b = track(await connected(S2, B.cookie));
    await emit(b, 'chat:join', { roomId: R });
    const before = await lastId(R);
    const closed = once(b, 'disconnect', 5000);
    await S2.stop();
    expect(await closed).not.toBeNull();
    const ids: number[] = [];
    for (let i = 0; i < 2; i++) {
      const r = await emit<{ message: Msg }>(a, 'message:send', { roomId: R, content: `재시작 중 ${i}`, clientMessageId: cid(`rs${i}`) });
      if (r.ok) ids.push(r.data.message.id);
    }
    S2 = await startServer(4003);
    const b2 = track(await connected(S2, B.cookie));
    expect((await emit(b2, 'chat:join', { roomId: R })).ok).toBe(true);
    const got = (await messagesAfter(S2, B, R, before)).map((m) => m.id);
    expect(ids.every((id) => got.includes(id))).toBe(true);
  }, 60_000);

  it('Redis 중단: 서버는 죽지 않고 같은 서버 사용자 채팅·DB 저장 유지, 다른 서버 전달만 중단 → 복구 후 정상화', async () => {
    await sleep(10_500);
    const a = track(await connected(S1, A.cookie));
    const bSame = track(await connected(S1, B.cookie));
    const bOther = track(await connected(S2, B.cookie));
    await emit(a, 'chat:join', { roomId: R });
    await emit(bSame, 'chat:join', { roomId: R });
    await emit(bOther, 'chat:join', { roomId: R });
    const before = await lastId(R);

    execFileSync('docker', ['stop', 'timemate-redis-test']);
    try {
      await sleep(1000);
      const sameWait = once<Msg>(bSame, 'message:new', 4000, (m) => m.content === 'Redis 없이');
      const otherGot = collect<Msg>(bOther, 'message:new');
      const ack = await emit<{ message: Msg }>(a, 'message:send', { roomId: R, content: 'Redis 없이', clientMessageId: cid('nored') });
      expect(ack.ok).toBe(true); // MySQL 저장 + ACK
      expect(await sameWait).not.toBeNull(); // 같은 서버 소켓은 받음
      await sleep(800);
      expect(otherGot.items.filter((m) => m.content === 'Redis 없이')).toHaveLength(0); // 다른 서버는 못 받음 (한계)
      expect((await fetch(`${S1.api}/health`)).status).toBe(200); // 프로세스 생존
      expect((await fetch(`${S2.api}/health`)).status).toBe(200);
      const health = await (await fetch(`${S1.api}/health`)).json();
      expect(health.redis).toBe('down');
      expect((await waitConnect(track(connect(S1, A.cookie)))).ok).toBe(false); // 새 연결은 인증(Redis 블랙리스트) 확인 불가 → fail-closed
    } finally {
      execFileSync('docker', ['start', 'timemate-redis-test']);
    }
    // 복구: adapter 재연결 대기
    let back = false;
    for (let i = 0; i < 40 && !back; i++) {
      await sleep(500);
      const m = await api<{ redisAdapter: { pub: boolean; sub: boolean } }>(S1, 'GET', '/health/realtime', A.cookie);
      back = m.status === 200 && !!m.body?.data?.redisAdapter.pub && !!m.body?.data?.redisAdapter.sub;
    }
    expect(back).toBe(true);
    await sleep(1000);
    const otherWait = once<Msg>(bOther, 'message:new', 5000, (m) => m.content === 'Redis 복구 후');
    await emit(a, 'message:send', { roomId: R, content: 'Redis 복구 후', clientMessageId: cid('red') });
    expect(await otherWait).not.toBeNull(); // 서버 간 전달 정상화
    const recovered = (await messagesAfter(S2, B, R, before)).map((m) => m.content);
    expect(recovered).toContain('Redis 없이'); // 놓친 메시지는 REST 로 복구
  }, 60_000);

  it('실시간 지표: 저장 성공·중복·연결 수가 집계되고 메시지 본문은 없음', async () => {
    const m = await api<{ counters: Record<string, number>; sendAckMs: { p50: number | null }; redisAdapter: { enabled: boolean } }>(S1, 'GET', '/health/realtime', A.cookie);
    expect(m.status).toBe(200);
    expect(m.body!.data!.counters.messageSaved).toBeGreaterThan(0);
    expect(m.body!.data!.redisAdapter.enabled).toBe(true);
    expect(JSON.stringify(m.body)).not.toContain('안녕하세요');
    expect(redisTest('ping')).toBe('PONG');
  });
});
