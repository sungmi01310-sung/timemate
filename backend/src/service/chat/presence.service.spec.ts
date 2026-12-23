import { PresenceService } from './presence.service.js';
import { PRESENCE_SOCKET_TTL_MS } from '../../config/chat.constants.js';

/** 테스트용 메모리 Redis — PresenceService 가 쓰는 명령만 */
function fakeRedis() {
  const z = new Map<string, Map<string, number>>();
  const sets = new Map<string, Set<string>>();
  const kv = new Map<string, string>();
  let down = false;
  const zs = (k: string) => z.get(k) ?? z.set(k, new Map()).get(k)!;
  const st = (k: string) => sets.get(k) ?? sets.set(k, new Set()).get(k)!;
  const num = (v: number | string) =>
    v === '+inf' ? Infinity : v === '-inf' ? -Infinity : Number(v);
  const ops = {
    zRemRangeByScore: (
      k: string,
      min: number | string,
      max: number | string,
    ) => {
      let n = 0;
      for (const [m, sc] of zs(k)) {
        if (sc >= num(min) && sc <= num(max)) {
          zs(k).delete(m);
          n++;
        }
      }
      return n;
    },
    zAdd: (k: string, e: { score: number; value: string }) => {
      const had = zs(k).has(e.value);
      zs(k).set(e.value, e.score);
      return had ? 0 : 1;
    },
    zCard: (k: string) => zs(k).size,
    zRem: (k: string, m: string) => (zs(k).delete(m) ? 1 : 0),
    zCount: (k: string, min: number | string, max: number | string) =>
      [...zs(k).values()].filter((s) => s >= num(min) && s <= num(max)).length,
    sAdd: (k: string, m: string) => (st(k).has(m) ? 0 : (st(k).add(m), 1)),
    sRem: (k: string, m: string) => (st(k).delete(m) ? 1 : 0),
    sMembers: (k: string) => [...st(k)],
    set: (k: string, v: string) => (kv.set(k, v), 'OK'),
    get: (k: string) => kv.get(k) ?? null,
  };
  type Ops = typeof ops;
  const guard = <T>(fn: () => T) =>
    down ? Promise.reject(new Error('redis down')) : Promise.resolve(fn());
  const client: Record<string, unknown> = {
    multi() {
      const queue: (() => unknown)[] = [];
      const m: Record<string, unknown> = {
        exec: () => guard(() => queue.map((q) => q())),
      };
      for (const name of Object.keys(ops) as (keyof Ops)[]) {
        m[name] = (...args: unknown[]) => {
          queue.push(() =>
            (ops[name] as (...a: unknown[]) => unknown)(...args),
          );
          return m;
        };
      }
      return m;
    },
  };
  for (const name of Object.keys(ops) as (keyof Ops)[])
    client[name] = (...args: unknown[]) =>
      guard(() => (ops[name] as (...a: unknown[]) => unknown)(...args));
  return { client, z, setDown: (v: boolean) => (down = v) };
}

describe('PresenceService (Redis 기반 접속 상태)', () => {
  afterEach(() => vi.useRealTimers());

  it('여러 탭: 첫 연결에만 온라인, 마지막 연결이 끊길 때만 오프라인 + 마지막 접속 시각', async () => {
    const { client } = fakeRedis();
    const p = new PresenceService(client as never);
    expect(await p.connect(1, 'a')).toBe(true);
    expect(await p.connect(1, 'b')).toBe(false);
    expect(await p.disconnect(1, 'a')).toBeNull();
    expect(await p.isOnline(1)).toBe(true);
    const off = await p.disconnect(1, 'b');
    expect(off?.memberId).toBe(1);
    expect(await p.isOnline(1)).toBe(false);
    expect(await p.lastSeen(1)).toBeInstanceOf(Date);
  });

  it('서버 두 대: 한 서버의 연결이 끊겨도 다른 서버 연결이 있으면 온라인 유지', async () => {
    const { client } = fakeRedis();
    const a = new PresenceService(client as never);
    const b = new PresenceService(client as never);
    expect(await a.connect(1, 's1')).toBe(true);
    expect(await b.connect(1, 's1')).toBe(false); // socket.id 가 같아도 서버별로 구분
    expect(await a.disconnect(1, 's1')).toBeNull();
    expect(await b.isOnline(1)).toBe(true);
    expect(await a.liveCount(1)).toBe(1);
  });

  it('서버 비정상 종료: heartbeat 가 멈춘 항목은 TTL 뒤 sweep 에서 오프라인 1회만', async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { client } = fakeRedis();
    const crashed = new PresenceService(client as never);
    const alive = new PresenceService(client as never);
    const other = new PresenceService(client as never);
    await crashed.connect(1, 'x');
    await alive.connect(2, 'y');
    vi.setSystemTime(1_000_000 + PRESENCE_SOCKET_TTL_MS / 2);
    await alive.heartbeat(); // 살아 있는 서버만 연장
    vi.setSystemTime(1_000_000 + PRESENCE_SOCKET_TTL_MS + 1);
    const [r1, r2] = [await alive.sweep(), await other.sweep()];
    expect(r1.map((c) => c.memberId)).toEqual([1]);
    expect(r2).toEqual([]); // 다른 서버가 또 알리지 않음
    expect(await other.isOnline(1)).toBe(false);
    expect(await other.isOnline(2)).toBe(true);
  });

  it('Redis 장애: 이 서버 연결 기준으로 대체, 복구 후 heartbeat 로 항목 재등록', async () => {
    const r = fakeRedis();
    const p = new PresenceService(r.client as never);
    r.setDown(true);
    expect(await p.connect(3, 'a')).toBe(true); // 예외 없이 동작
    expect(await p.isOnline(3)).toBe(true);
    r.setDown(false);
    expect(await p.isOnline(3)).toBe(false); // Redis 에는 아직 없음
    await p.heartbeat();
    expect(await p.isOnline(3)).toBe(true);
  });
});
