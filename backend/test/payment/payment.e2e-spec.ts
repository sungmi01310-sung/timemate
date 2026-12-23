/**
 * 결제·정산 통합 / 동시성 / 장애 복구 E2E (STEP 15)
 *
 * - 실제 서버 프로세스 2대(4002 · 4003)가 같은 테스트 DB(timemate_test)·테스트 Redis(6381)를 쓴다. 개발 DB 는 쓰지 않는다.
 * - 동시 요청은 서로 독립된 HTTP 요청(별도 커넥션·별도 트랜잭션)으로 보낸다. 단일 트랜잭션 안의 Promise.all 이 아니다.
 * - 검증은 API 응답 + 테스트 DB 직접 조회(지갑·원장·잠금·정산·Outbox·멱등성 기록)로 한다.
 *
 * 테스트 픽스처 (테스트 DB 에서만):
 *   1) 정산 시험을 위해 확정된 예약의 startAt/endAt 을 과거로 옮긴다 (실제 서비스는 시작 시각이 지나야 완료 확인 가능)
 *   2) 원자성 시험(G)은 tbl_coin_ledger 에 BEFORE INSERT 트리거를 잠시 만들어 특정 재능 제목의 원장 INSERT 만 실패시키고, 끝나면 지운다
 *   코인 잔액은 직접 바꾸지 않는다 (모든 회원은 가입 시 초기 지급 3 TC 그대로).
 *
 * 준비: npm run build · 테스트 DB 마이그레이션 적용 · docker 테스트 Redis(6381) 실행
 */
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import {
  connected,
  createUser,
  nextSlot,
  sleep,
  startServer,
  testDatabaseUrl,
  type ServerHandle,
  type TestUser,
} from '../socket/harness.js';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

const ORIGIN = 'http://localhost:3100';
let S1: ServerHandle;
let S2: ServerHandle;
let db: PrismaClient;

interface Res {
  status: number;
  body: {
    success?: boolean;
    message?: string;
    data?: Record<string, unknown>;
    code?: string;
    retryable?: boolean;
  } | null;
  replayed: boolean;
}

async function call(
  server: ServerHandle,
  method: string,
  path: string,
  user: TestUser,
  opts: { key?: string; body?: unknown } = {},
): Promise<Res> {
  const res = await fetch(server.api + path, {
    method,
    headers: {
      Origin: ORIGIN,
      'Content-Type': 'application/json',
      Cookie: user.cookie,
      ...(opts.key ? { 'Idempotency-Key': opts.key } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* 본문 없음 */
  }
  return {
    status: res.status,
    body,
    replayed: res.headers.get('idempotent-replayed') === 'true',
  };
}

const confirm = (s: ServerHandle, u: TestUser, id: number, key?: string) =>
  call(s, 'POST', `/bookings/${id}/confirm`, u, { key });
const complete = (s: ServerHandle, u: TestUser, id: number, key?: string) =>
  call(s, 'POST', `/bookings/${id}/complete`, u, { key });
const cancel = (
  s: ServerHandle,
  u: TestUser,
  id: number,
  key?: string,
  reason?: string,
) =>
  call(s, 'PATCH', `/bookings/${id}/cancel`, u, {
    key,
    body: reason ? { reason } : {},
  });
const dispute = (s: ServerHandle, u: TestUser, id: number) =>
  call(s, 'POST', `/bookings/${id}/dispute`, u, {
    body: { reason: 'OTHER', description: 'E2E 동시성 시험용 문제 신고입니다' },
  });

const key = () => `e2e-${crypto.randomUUID()}`;
const codeOf = (r: Res) => r.body?.code;

/** 120분 재능(2 TC) 등록 → 신청 → 수락. 상태 ACCEPTED 인 예약 id */
async function acceptedBooking(
  provider: TestUser,
  requester: TestUser,
  title = `결제 E2E ${Date.now()}`,
): Promise<number> {
  const t = await call(S1, 'POST', '/talents', provider, {
    body: {
      title,
      category: 'dev',
      summary: '결제 테스트용 재능입니다',
      description:
        '결제·정산 동시성과 장애 복구를 확인하기 위한 테스트 재능입니다. 테스트 DB 에만 존재합니다.',
      offerings: ['테스트'],
      targets: ['테스트'],
      durationMinutes: 120,
      meetingType: 'ONLINE',
      availability: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        dayOfWeek: d,
        start: '10:00',
        end: '22:00',
      })),
      blockedDates: [],
    },
  });
  if (t.status !== 201)
    throw new Error(`재능 등록 실패 ${t.status} ${t.body?.message}`);
  const bk = await call(S1, 'POST', '/bookings', requester, {
    body: {
      talentId: t.body!.data!.id,
      startAt: nextSlot(),
      message: '결제 E2E 테스트 신청입니다',
    },
  });
  if (bk.status !== 201)
    throw new Error(`신청 실패 ${bk.status} ${bk.body?.message}`);
  const id = bk.body!.data!.id as number;
  const ac = await call(S1, 'PATCH', `/bookings/${id}/accept`, provider);
  if (ac.status !== 200) throw new Error(`수락 실패 ${ac.status}`);
  return id;
}

/** 픽스처: 시작 시각을 과거로 (테스트 DB 전용) */
async function moveToPast(bookingId: number) {
  await db.$executeRaw`UPDATE tbl_booking SET startAt = startAt - INTERVAL 10 DAY, endAt = endAt - INTERVAL 10 DAY WHERE id = ${bookingId}`;
}

async function confirmedStarted(provider: TestUser, requester: TestUser) {
  const id = await acceptedBooking(provider, requester);
  const r = await confirm(S1, requester, id);
  if (r.status !== 200) throw new Error(`확정 실패 ${r.status}`);
  await moveToPast(id);
  return id;
}

/** 트리거 DDL 은 Prisma(prepared statement)로 실행할 수 없어 컨테이너의 mysql CLI 로 테스트 DB 에만 실행 (비밀번호는 컨테이너 환경변수, 출력하지 않음) */
function mysqlTestDb(sql: string) {
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'timemate-mysql',
      'sh',
      '-c',
      'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" timemate_test 2>/dev/null',
    ],
    { input: sql },
  );
}
const DROP_TRIGGER = 'DROP TRIGGER IF EXISTS e2e_fail_ledger;';

const wallet = (memberId: number) =>
  db.wallet.findUniqueOrThrow({ where: { memberId } });
const booking = (id: number) => db.booking.findUniqueOrThrow({ where: { id } });
const ledgerCount = (bookingId: number, type?: string) =>
  db.coinLedger.count({
    where: { bookingId, ...(type ? { type: type as never } : {}) },
  });

/** 지갑 잔액 = 원장 합계 (회원 단위) */
async function ledgerMatchesWallet(memberId: number) {
  const w = await wallet(memberId);
  const sum = await db.coinLedger.aggregate({
    where: { walletId: w.id },
    _sum: { availableDelta: true, lockedDelta: true },
  });
  return (
    sum._sum.availableDelta === w.availableBalance &&
    sum._sum.lockedDelta === w.lockedBalance
  );
}

/** 서로 독립된 HTTP 요청을 두 서버에 번갈아 보낸다 */
const fanOut = <T>(
  n: number,
  fn: (server: ServerHandle, i: number) => Promise<T>,
) => Promise.all(Array.from({ length: n }, (_, i) => fn(i % 2 ? S2 : S1, i)));

beforeAll(async () => {
  db = new PrismaClient({ datasourceUrl: testDatabaseUrl() });
  const name = await db.$queryRaw<{ d: string }[]>`SELECT DATABASE() AS d`;
  if (name[0].d !== 'timemate_test')
    throw new Error('테스트 DB 가 아니면 실행하지 않는다');
  [S1, S2] = await Promise.all([startServer(4002), startServer(4003)]);
});

afterAll(async () => {
  try {
    mysqlTestDb(DROP_TRIGGER);
  } catch {
    /* 이미 없음 */
  }
  await Promise.all([S1?.stop(), S2?.stop()]);
  await db?.$disconnect();
});

// ───────────────────────── 기본 흐름 (시나리오 A~F) ─────────────────────────

describe('결제 흐름', () => {
  it('A. 확정 → LOCK: 사용 가능 3→1, 잠금 0→2, 원장 1건(transactionId), 응답 code 없음', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pa'),
      createUser(S1, 'ra'),
    ]);
    const id = await acceptedBooking(p, r);
    const res = await confirm(S1, r, id, key());
    expect(res.status).toBe(200);
    expect(res.replayed).toBe(false);
    const w = await wallet(r.id);
    expect([w.availableBalance, w.lockedBalance]).toEqual([1, 2]);
    const lock = await db.coinLedger.findFirstOrThrow({
      where: { bookingId: id, type: 'LOCK' },
    });
    expect(lock.idempotencyKey).toBe(`lock:${id}`);
    expect(lock.transactionId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await booking(id)).status).toBe('CONFIRMED');
    expect(await ledgerMatchesWallet(r.id)).toBe(true);
  });

  it('B. 양측 완료 → 정산: 신청자 잠금 2→0, 제공자 3→5, 같은 transactionId 의 원장 2건', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pb'),
      createUser(S1, 'rb'),
    ]);
    const id = await confirmedStarted(p, r);
    expect((await complete(S1, r, id)).status).toBe(200);
    expect((await booking(id)).status).toBe('CONFIRMED');
    const last = await complete(S2, p, id, key());
    expect(last.status).toBe(200);
    expect((await booking(id)).status).toBe('COMPLETED');
    const [wr, wp] = await Promise.all([wallet(r.id), wallet(p.id)]);
    expect([wr.availableBalance, wr.lockedBalance]).toEqual([1, 0]);
    expect([wp.availableBalance, wp.lockedBalance]).toEqual([5, 0]);
    const settle = await db.coinLedger.findMany({
      where: { bookingId: id, type: { in: ['SETTLE_SPEND', 'SETTLE_EARN'] } },
    });
    expect(settle).toHaveLength(2);
    expect(settle[0].transactionId).toBe(settle[1].transactionId);
    expect(await db.settlement.count({ where: { bookingId: id } })).toBe(1);
  });

  it('C. 확정 후 시작 전 취소 → 전액 반환 (제공자도 가능)', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pc'),
      createUser(S1, 'rc'),
    ]);
    const id = await acceptedBooking(p, r);
    await confirm(S1, r, id);
    const res = await cancel(S2, p, id, key(), '일정 변경');
    expect(res.status).toBe(200);
    const w = await wallet(r.id);
    expect([w.availableBalance, w.lockedBalance]).toEqual([3, 0]);
    expect(
      (await db.coinLock.findUniqueOrThrow({ where: { bookingId: id } }))
        .status,
    ).toBe('RELEASED');
    expect(await ledgerCount(id, 'REFUND')).toBe(1);
  });

  it('D. 오류 코드: 이미 확정 / 정산 후 취소 / 취소 후 완료 / 제3자', async () => {
    const [p, r, x] = await Promise.all([
      createUser(S1, 'pd'),
      createUser(S1, 'rd'),
      createUser(S1, 'xd'),
    ]);
    const id = await acceptedBooking(p, r);
    await confirm(S1, r, id);
    expect(codeOf(await confirm(S1, r, id))).toBe('COIN_ALREADY_LOCKED');
    expect(codeOf(await confirm(S1, p, id))).toBe('FORBIDDEN');
    expect(codeOf(await confirm(S1, x, id))).toBe('TRADE_NOT_FOUND');
    await cancel(S1, r, id);
    expect(codeOf(await cancel(S1, r, id))).toBe('ALREADY_REFUNDED');
    expect(codeOf(await complete(S1, r, id))).toBe('ALREADY_REFUNDED');

    const id2 = await confirmedStarted(p, r);
    await complete(S1, r, id2);
    await complete(S1, p, id2);
    expect(codeOf(await cancel(S1, r, id2))).toBe('ALREADY_SETTLED');
    expect((await dispute(S1, p, id2)).body?.code).toBe('ALREADY_SETTLED');
  });

  it('E. 잘못된 Idempotency-Key 형식 → 400 IDEMPOTENCY_KEY_INVALID, 코인 그대로', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pe'),
      createUser(S1, 're'),
    ]);
    const id = await acceptedBooking(p, r);
    const res = await confirm(S1, r, id, 'bad key!');
    expect(res.status).toBe(400);
    expect(codeOf(res)).toBe('IDEMPOTENCY_KEY_INVALID');
    expect((await wallet(r.id)).lockedBalance).toBe(0);
  });

  it('F. 같은 키 재전송(응답 유실 가정) → 저장된 결과 재응답, 코인 1회만 / 같은 키 다른 내용 → 422', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pf'),
      createUser(S1, 'rf'),
    ]);
    const id = await acceptedBooking(p, r);
    const k = key();
    const first = await confirm(S1, r, id, k);
    const again = await confirm(S2, r, id, k);
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.replayed).toBe(true);
    expect(await ledgerCount(id, 'LOCK')).toBe(1);
    expect((await wallet(r.id)).lockedBalance).toBe(2);

    // 취소: 같은 키인데 사유가 다르면 다른 요청 → 422
    const ck = key();
    expect((await cancel(S1, r, id, ck, '사유 하나')).status).toBe(200);
    const diff = await cancel(S1, r, id, ck, '사유 둘');
    expect(diff.status).toBe(422);
    expect(codeOf(diff)).toBe('IDEMPOTENCY_CONFLICT');
    expect(await ledgerCount(id, 'REFUND')).toBe(1);
  });
});

// ───────────────────────── G. 원자성 (중간 실패 시 전부 롤백) ─────────────────────────

describe('G. 원자성', () => {
  it('원장 INSERT 가 실패하면 잔액·잠금·상태·이력·Outbox·멱등성 기록이 모두 롤백, 같은 키로 재시도 가능', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pg'),
      createUser(S1, 'rg'),
    ]);
    const title = `원자성 E2E-FAIL ${Date.now()}`;
    const id = await acceptedBooking(p, r, title);
    const before = await wallet(r.id);
    const historyBefore = await db.bookingStatusHistory.count({
      where: { bookingId: id },
    });
    const outboxBefore = await db.outboxEvent.count({
      where: { aggregateId: id },
    });

    mysqlTestDb(`${DROP_TRIGGER}
      DELIMITER //
      CREATE TRIGGER e2e_fail_ledger BEFORE INSERT ON tbl_coin_ledger FOR EACH ROW
      BEGIN IF NEW.description LIKE '%E2E-FAIL%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'e2e forced ledger failure'; END IF; END//
      DELIMITER ;`);
    const k = key();
    let failed: Res;
    try {
      failed = await confirm(S1, r, id, k);
    } finally {
      mysqlTestDb(DROP_TRIGGER);
    }
    expect(failed.status).toBeGreaterThanOrEqual(500);
    // 사용자에게 DB 내부 문구가 나가지 않는다
    expect(JSON.stringify(failed.body)).not.toContain('e2e forced');

    const after = await wallet(r.id);
    expect([after.availableBalance, after.lockedBalance]).toEqual([
      before.availableBalance,
      before.lockedBalance,
    ]);
    expect((await booking(id)).status).toBe('ACCEPTED');
    expect(await db.coinLock.count({ where: { bookingId: id } })).toBe(0);
    expect(await ledgerCount(id)).toBe(0);
    expect(
      await db.bookingStatusHistory.count({ where: { bookingId: id } }),
    ).toBe(historyBefore);
    expect(await db.outboxEvent.count({ where: { aggregateId: id } })).toBe(
      outboxBefore,
    );
    expect(
      await db.idempotencyRecord.count({ where: { idempotencyKey: k } }),
    ).toBe(0);

    // 트리거 제거 후 같은 키로 다시 → 정상 처리 (실패한 요청은 기록이 없으므로 새로 실행)
    const retry = await confirm(S2, r, id, k);
    expect(retry.status).toBe(200);
    expect(retry.replayed).toBe(false);
    expect((await wallet(r.id)).lockedBalance).toBe(2);
  });
});

// ───────────────────────── 동시성 (서버 2대 · 독립 HTTP 요청) ─────────────────────────

describe('동시성', () => {
  it('1. 3 TC 회원이 2 TC 거래 2건을 두 서버에서 동시에 확정 → 1건만 성공, 다른 1건 INSUFFICIENT_BALANCE, 음수 없음', async () => {
    const [p1, p2, r] = await Promise.all([
      createUser(S1, 'p1'),
      createUser(S1, 'p2'),
      createUser(S1, 'r1'),
    ]);
    const a = await acceptedBooking(p1, r);
    const b = await acceptedBooking(p2, r);
    const res = await Promise.all([confirm(S1, r, a), confirm(S2, r, b)]);
    const ok = res.filter((x) => x.status === 200);
    const fail = res.filter((x) => x.status !== 200);
    expect(ok).toHaveLength(1);
    expect(fail.map(codeOf)).toEqual(['INSUFFICIENT_BALANCE']);
    const w = await wallet(r.id);
    expect([w.availableBalance, w.lockedBalance]).toEqual([1, 2]);
    expect(await ledgerMatchesWallet(r.id)).toBe(true);
  });

  it('2. 같은 거래 확정 100건(키 없음, 서버 2대) → 정확히 1건 성공, LOCK 원장 1건', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'p100'),
      createUser(S1, 'r100'),
    ]);
    const id = await acceptedBooking(p, r);
    const res = await fanOut(100, (s) => confirm(s, r, id));
    const ok = res.filter((x) => x.status === 200).length;
    const codes = new Set(res.filter((x) => x.status !== 200).map(codeOf));
    expect(ok).toBe(1);
    expect(
      [...codes].every(
        (c) => c === 'COIN_ALREADY_LOCKED' || c === 'TRANSACTION_CONFLICT',
      ),
    ).toBe(true);
    expect(res.every((x) => x.status === 200 || x.status === 409)).toBe(true);
    expect(await ledgerCount(id, 'LOCK')).toBe(1);
    const w = await wallet(r.id);
    expect([w.availableBalance, w.lockedBalance]).toEqual([1, 2]);
  });

  it('2-b. 같은 키로 확정 50건 동시 → 모두 같은 결과, 실제 실행 1건(나머지 재응답)', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pk'),
      createUser(S1, 'rk'),
    ]);
    const id = await acceptedBooking(p, r);
    const k = key();
    const res = await fanOut(50, (s) => confirm(s, r, id, k));
    expect(res.every((x) => x.status === 200)).toBe(true);
    expect(res.filter((x) => !x.replayed)).toHaveLength(1);
    expect(await ledgerCount(id, 'LOCK')).toBe(1);
    expect(
      await db.idempotencyRecord.count({ where: { idempotencyKey: k } }),
    ).toBe(1);
  });

  it('3. 정산 100건 동시(양측 50건씩, 서버 2대) → 정산 1회, 제공자 +2, 원장 정산 2건', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'ps'),
      createUser(S1, 'rs'),
    ]);
    const id = await confirmedStarted(p, r);
    const res = await fanOut(100, (s, i) => complete(s, i < 50 ? r : p, id));
    expect(res.every((x) => x.status === 200 || x.status === 409)).toBe(true);
    expect((await booking(id)).status).toBe('COMPLETED');
    expect(await db.settlement.count({ where: { bookingId: id } })).toBe(1);
    expect(await ledgerCount(id, 'SETTLE_SPEND')).toBe(1);
    expect(await ledgerCount(id, 'SETTLE_EARN')).toBe(1);
    const [wr, wp] = await Promise.all([wallet(r.id), wallet(p.id)]);
    expect([
      wr.availableBalance,
      wr.lockedBalance,
      wp.availableBalance,
    ]).toEqual([1, 0, 5]);
    expect(
      (await ledgerMatchesWallet(r.id)) && (await ledgerMatchesWallet(p.id)),
    ).toBe(true);
  });

  it('4. 정산과 문제 신고 경쟁 → 둘 중 하나만 반영 (정산이면 SETTLED, 신고면 LOCKED 보류)', async () => {
    for (let round = 0; round < 5; round++) {
      const [p, r] = await Promise.all([
        createUser(S1, 'pr'),
        createUser(S1, 'rr'),
      ]);
      const id = await confirmedStarted(p, r);
      await complete(S1, r, id); // 신청자는 완료 확인 → 제공자의 완료(정산) vs 제공자의 신고
      const [c, d] = await Promise.all([
        complete(S1, p, id),
        dispute(S2, p, id),
      ]);
      const b = await booking(id);
      const lock = await db.coinLock.findUniqueOrThrow({
        where: { bookingId: id },
      });
      expect([c.status, d.status].filter((s) => s === 200)).toHaveLength(1);
      if (b.status === 'COMPLETED') {
        expect(lock.status).toBe('SETTLED');
        expect(await db.tradeDispute.count({ where: { bookingId: id } })).toBe(
          0,
        );
      } else {
        expect(b.status).toBe('DISPUTED');
        expect(lock.status).toBe('LOCKED');
        expect(await db.settlement.count({ where: { bookingId: id } })).toBe(0);
      }
    }
  });

  it('5. 양측이 동시에 완료 확인 → 둘 다 성공, 정산 1회', async () => {
    for (let round = 0; round < 5; round++) {
      const [p, r] = await Promise.all([
        createUser(S1, 'pw'),
        createUser(S1, 'rw'),
      ]);
      const id = await confirmedStarted(p, r);
      const res = await Promise.all([complete(S1, r, id), complete(S2, p, id)]);
      expect(res.map((x) => x.status)).toEqual([200, 200]);
      expect((await booking(id)).status).toBe('COMPLETED');
      expect(await db.settlement.count({ where: { bookingId: id } })).toBe(1);
      expect((await wallet(p.id)).availableBalance).toBe(5);
    }
  });

  it('6. 확정 취소 동시(신청자·제공자, 서버 2대) → 반환 1회', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pq'),
      createUser(S1, 'rq'),
    ]);
    const id = await acceptedBooking(p, r);
    await confirm(S1, r, id);
    const res = await fanOut(20, (s, i) => cancel(s, i % 2 ? p : r, id));
    expect(res.filter((x) => x.status === 200)).toHaveLength(1);
    expect(await ledgerCount(id, 'REFUND')).toBe(1);
    const w = await wallet(r.id);
    expect([w.availableBalance, w.lockedBalance]).toEqual([3, 0]);
  });
});

// ───────────────────────── 장애 복구 ─────────────────────────

describe('장애 복구', () => {
  it('Outbox: 워커가 꺼진 서버에서 커밋 → 다른 서버 워커가 발행, 소켓으로 eventId·version 포함 수신', async () => {
    const S3 = await startServer(4004, { OUTBOX_WORKER_ENABLED: 'false' });
    try {
      const [p, r] = await Promise.all([
        createUser(S1, 'po'),
        createUser(S1, 'ro'),
      ]);
      const id = await acceptedBooking(p, r);
      const sock = await connected(S2, p.cookie);
      const got: {
        eventId?: string;
        version?: number;
        event?: string;
        bookingId?: number;
      }[] = [];
      sock.on('trade:updated', (e) => got.push(e));
      expect((await confirm(S3, r, id)).status).toBe(200);
      for (
        let i = 0;
        i < 40 &&
        !got.some((e) => e.bookingId === id && e.event === 'trade.confirmed');
        i++
      )
        await sleep(100);
      const ev = got.find((e) => e.bookingId === id);
      expect(ev?.eventId).toMatch(/^[0-9a-f-]{36}$/);
      expect(typeof ev?.version).toBe('number');
      let row = await db.outboxEvent.findFirstOrThrow({
        where: { aggregateId: id, eventType: 'trade.confirmed' },
      });
      for (let i = 0; i < 20 && row.status !== 'PUBLISHED'; i++) {
        await sleep(100);
        row = await db.outboxEvent.findFirstOrThrow({ where: { id: row.id } });
      }
      expect(row.status).toBe('PUBLISHED');
      sock.close();
    } finally {
      await S3.stop();
    }
  });

  it('Outbox 재발행(PUBLISHED→PENDING 되돌림) → 같은 eventId 로 다시 전달, 코인 변화 없음', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'pp'),
      createUser(S1, 'rp'),
    ]);
    const id = await acceptedBooking(p, r);
    const sock = await connected(S1, r.cookie);
    const got: { eventId?: string; bookingId?: number }[] = [];
    sock.on('trade:updated', (e) => got.push(e));
    await confirm(S1, r, id);
    for (let i = 0; i < 30 && !got.some((e) => e.bookingId === id); i++)
      await sleep(100);
    const w1 = await wallet(r.id);
    const row = await db.outboxEvent.findFirstOrThrow({
      where: { aggregateId: id, eventType: 'trade.confirmed' },
    });
    await db.outboxEvent.update({
      where: { id: row.id },
      data: { status: 'PENDING', availableAt: new Date(), publishedAt: null },
    });
    for (
      let i = 0;
      i < 40 && got.filter((e) => e.eventId === row.eventId).length < 2;
      i++
    )
      await sleep(100);
    expect(got.filter((e) => e.eventId === row.eventId)).toHaveLength(2); // 클라이언트는 eventId 로 중복을 거른다
    const w2 = await wallet(r.id);
    expect([w2.availableBalance, w2.lockedBalance]).toEqual([
      w1.availableBalance,
      w1.lockedBalance,
    ]);
    expect(await ledgerCount(id)).toBe(1);
    sock.close();
  });

  it('서버 재시작: 요청 직후 서버 종료 → 다른 서버에 같은 키로 재전송 → 코인 1회', async () => {
    const S4 = await startServer(4005);
    const [p, r] = await Promise.all([
      createUser(S1, 'pz'),
      createUser(S1, 'rz'),
    ]);
    const id = await acceptedBooking(p, r);
    const k = key();
    const inflight = confirm(S4, r, id, k).catch(() => null);
    await sleep(5);
    await S4.stop();
    await inflight;
    const again = await confirm(S1, r, id, k);
    expect(again.status).toBe(200);
    expect(await ledgerCount(id, 'LOCK')).toBe(1);
    expect((await wallet(r.id)).lockedBalance).toBe(2);
    expect(await ledgerMatchesWallet(r.id)).toBe(true);
  });

  it('Redis 장애: 인증이 fail-closed(503)로 막아 코인 변화 없음 → 복구 후 같은 키로 1회 처리', async () => {
    const [p, r] = await Promise.all([
      createUser(S1, 'px'),
      createUser(S1, 'rx'),
    ]);
    const id = await acceptedBooking(p, r);
    const k = key();
    execFileSync('docker', ['stop', 'timemate-redis-test'], {
      stdio: 'ignore',
    });
    let during: Res;
    try {
      during = await confirm(S1, r, id, k);
    } finally {
      execFileSync('docker', ['start', 'timemate-redis-test'], {
        stdio: 'ignore',
      });
    }
    // 기존 정책(STEP 5): Redis(토큰 블랙리스트) 확인이 안 되면 인증을 통과시키지 않는다 → 결제 로직까지 가지 않음
    expect(during.status).toBe(503);
    expect((await wallet(r.id)).lockedBalance).toBe(0);
    expect(await ledgerCount(id)).toBe(0);
    let after: Res | null = null;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      after = await confirm(S1, r, id, k);
      if (after.status !== 503) break;
    }
    expect(after?.status).toBe(200);
    expect(await ledgerCount(id, 'LOCK')).toBe(1);
    expect((await wallet(r.id)).lockedBalance).toBe(2);
  });
});

// ───────────────────────── 지표 · 정합성 ─────────────────────────

describe('지표 · 정합성', () => {
  it('/health/payments 지표와 정합성 점검(테스트 DB 전체) 이상 없음', async () => {
    const u = await createUser(S1, 'mt');
    await sleep(1500); // Outbox 잔여 발행 대기
    const h = await call(S1, 'GET', '/health/payments', u);
    expect(h.status).toBe(200);
    const data = h.body!.data as {
      counters: Record<string, number>;
      outboxWorker: boolean;
    };
    expect(data.outboxWorker).toBe(true);
    expect(data.counters.requests).toBeGreaterThan(0);
    const rc = await call(S2, 'GET', '/admin/payments/reconciliation', u);
    expect(rc.status).toBe(200);
    const report = rc.body!.data as { ok: boolean; issues: unknown[] };
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    console.log('[payment-e2e] S1 지표', JSON.stringify(data.counters));
  });
});
