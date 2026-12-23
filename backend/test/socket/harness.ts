/**
 * 실시간 통신 E2E 하네스 (STEP 14)
 *
 * - 실제 서버 프로세스(dist/main)를 여러 개 띄운다 → 다중 서버·재시작·Redis 장애를 그대로 재현
 * - DB: 격리된 테스트 DB (DATABASE_URL 의 DB 이름을 timemate_test 로 바꿈). 개발 DB 를 쓰지 않는다.
 * - Redis: 테스트 전용 컨테이너 (SOCKET_TEST_REDIS_URL, 기본 redis://127.0.0.1:6381)
 * - 클라이언트: 실제 socket.io-client (쿠키 인증, 토큰은 URL 에 넣지 않음)
 *
 * 준비: npm run build · docker run -d --name timemate-redis-test -p 127.0.0.1:6381:6379 redis:7.4-alpine
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { io, type Socket } from 'socket.io-client';

export const ORIGIN = 'http://localhost:3100';
export const PASS = 'timemate123';
const ROOT = resolve(import.meta.dirname, '../..');

function envFile() {
  const map = new Map<string, string>();
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) map.set(m[1], m[2].replace(/^"|"$/g, ''));
  }
  return map;
}

/** 개발 DB 이름을 테스트 DB 로 바꾼 주소 — 개발 DB 를 건드리지 않기 위해 DB 이름이 정확히 바뀌었는지 확인한다 */
export function testDatabaseUrl() {
  const base = process.env.SOCKET_TEST_DATABASE_URL ?? envFile().get('DATABASE_URL');
  if (!base) throw new Error('DATABASE_URL 없음');
  const url = new URL(base);
  url.pathname = '/timemate_test';
  if (!url.toString().includes('/timemate_test')) throw new Error('테스트 DB 주소를 만들지 못했어요');
  return url.toString();
}

export const TEST_REDIS_URL = process.env.SOCKET_TEST_REDIS_URL ?? 'redis://127.0.0.1:6381';

export interface ServerHandle {
  port: number;
  url: string;
  api: string;
  proc: ChildProcess;
  stop: () => Promise<void>;
}

export async function startServer(port: number, extraEnv: Record<string, string> = {}): Promise<ServerHandle> {
  const log = createWriteStream(join(tmpdir(), `timemate-socket-e2e-${port}.log`), { flags: 'a' });
  const proc = spawn(process.execPath, ['--env-file=.env', 'dist/main.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: testDatabaseUrl(),
      REDIS_URL: TEST_REDIS_URL,
      SOCKET_ADAPTER_KEY: 'timemate-e2e:socket.io',
      REALTIME_METRICS_OPEN: 'true',
      WEB_ORIGIN: ORIGIN,
      COOKIE_SECURE: 'false',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.pipe(log);
  proc.stderr?.pipe(log);
  const url = `http://localhost:${port}`;
  for (let i = 0; i < 120; i++) {
    if (proc.exitCode !== null) throw new Error(`서버 ${port} 시작 실패 (로그: ${join(tmpdir(), `timemate-socket-e2e-${port}.log`)})`);
    try {
      if ((await fetch(`${url}/api/health`)).ok) break;
    } catch {
      /* 아직 기동 중 */
    }
    await sleep(250);
  }
  return {
    port,
    url,
    api: `${url}/api`,
    proc,
    stop: () =>
      new Promise<void>((done) => {
        if (proc.exitCode !== null) return done();
        proc.once('exit', () => done());
        proc.kill();
      }),
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ApiResult<T = unknown> {
  status: number;
  body: { success?: boolean; message?: string; data?: T } | null;
  cookie: string;
}

export async function api<T = unknown>(server: ServerHandle, method: string, path: string, cookie?: string, body?: unknown): Promise<ApiResult<T>> {
  const res = await fetch(server.api + path, {
    method,
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 본문 없음 */
  }
  return {
    status: res.status,
    body: json,
    cookie: res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
}

export interface TestUser {
  id: number;
  email: string;
  nickname: string;
  cookie: string;
}

export async function createUser(server: ServerHandle, tag: string): Promise<TestUser> {
  const nickname = `${tag}${Date.now().toString(36).slice(-6)}${Math.random().toString(36).slice(2, 5)}`.slice(0, 20);
  const email = `${nickname}@e2e.timemate.test`;
  const reg = await api(server, 'POST', '/auth/register', undefined, {
    memberEmail: email,
    memberPassword: PASS,
    memberPasswordConfirm: PASS,
    memberName: '소켓테스트',
    memberNickname: nickname,
    agreeTerms: true,
    agreePrivacy: true,
    agreeMarketing: false,
  });
  if (reg.status !== 201) throw new Error(`가입 실패 ${reg.status} ${reg.body?.message}`);
  return login(server, email, nickname);
}

export async function login(server: ServerHandle, email: string, nickname = ''): Promise<TestUser> {
  const r = await api<{ id: number }>(server, 'POST', '/auth/login', undefined, { memberEmail: email, memberPassword: PASS, rememberMe: true });
  if (r.status !== 200 && r.status !== 201) throw new Error(`로그인 실패 ${r.status}`);
  return { id: r.body!.data!.id, email, nickname, cookie: r.cookie };
}

export function connect(server: ServerHandle, cookie: string | null, opts: { origin?: string | null } = {}): Socket {
  const origin = opts.origin === undefined ? ORIGIN : opts.origin;
  return io(server.url, {
    path: '/socket.io',
    transports: ['websocket'],
    extraHeaders: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
    reconnection: false,
    forceNew: true,
  });
}

export function waitConnect(s: Socket): Promise<{ ok: boolean; code?: string; message?: string }> {
  return new Promise((resolveFn) => {
    s.once('connect', () => resolveFn({ ok: true }));
    s.once('connect_error', (e: Error & { data?: { code?: string } }) => resolveFn({ ok: false, code: e.data?.code, message: e.message }));
  });
}

export async function connected(server: ServerHandle, cookie: string) {
  const s = connect(server, cookie);
  const r = await waitConnect(s);
  if (!r.ok) throw new Error(`소켓 연결 실패 ${r.code} ${r.message}`);
  return s;
}

/** 이벤트 하나 기다리기 (없으면 null) */
export function once<T = unknown>(s: Socket, ev: string, ms = 3000, pred: (p: T) => boolean = () => true): Promise<T | null> {
  return new Promise((resolveFn) => {
    const h = (p: T) => {
      if (!pred(p)) return;
      clearTimeout(t);
      s.off(ev, h);
      resolveFn(p);
    };
    const t = setTimeout(() => {
      s.off(ev, h);
      resolveFn(null);
    }, ms);
    s.on(ev, h);
  });
}

/** 받은 이벤트 모으기 */
export function collect<T = unknown>(s: Socket, ev: string) {
  const items: T[] = [];
  const h = (p: T) => items.push(p);
  s.on(ev, h);
  return { items, stop: () => s.off(ev, h) };
}

export type Ack<T = unknown> = { ok: true; data: T } | { ok: false; code: string; message: string; retryable: boolean };

export function emit<T = unknown>(s: Socket, ev: string, payload: unknown, ms = 5000): Promise<Ack<T>> {
  return s
    .timeout(ms)
    .emitWithAck(ev, payload)
    .catch(() => ({ ok: false, code: 'TIMEOUT', message: 'ack timeout', retryable: true })) as Promise<Ack<T>>;
}

export const cid = (n: number | string) => `e2e-${n}-${Math.random().toString(36).slice(2, 10)}`;

/** 재능 등록 → 예약 신청 (채팅방 자동 생성) */
let slotSeq = 0;
export function nextSlot() {
  const s = slotSeq++;
  const day = 3 + Math.floor(s / 6);
  const hour = 10 + 2 * (s % 6);
  const d = new Date(Date.now() + 9 * 3600e3 + day * 864e5).toISOString().slice(0, 10);
  return `${d}T${String(hour).padStart(2, '0')}:00:00+09:00`;
}

export async function createBookingRoom(server: ServerHandle, provider: TestUser, requester: TestUser) {
  const t = await api<{ id: number }>(server, 'POST', '/talents', provider.cookie, {
    title: `소켓 E2E 테스트 재능 ${Date.now()}`,
    category: 'dev',
    summary: '실시간 통신 테스트용 재능입니다',
    description: '실시간 채팅과 거래 이벤트를 확인하기 위한 테스트 재능입니다. 테스트 DB 에만 존재합니다.',
    offerings: ['테스트'],
    targets: ['테스트'],
    durationMinutes: 60,
    meetingType: 'ONLINE',
    availability: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, start: '10:00', end: '22:00' })),
    blockedDates: [],
  });
  if (t.status !== 201) throw new Error(`재능 등록 실패 ${t.status} ${t.body?.message}`);
  const bk = await api<{ id: number }>(server, 'POST', '/bookings', requester.cookie, { talentId: t.body!.data!.id, startAt: nextSlot(), message: '소켓 E2E 테스트 신청입니다' });
  if (bk.status !== 201) throw new Error(`예약 신청 실패 ${bk.status} ${bk.body?.message}`);
  const room = await api<{ id: number }>(server, 'GET', `/chat/rooms/by-booking/${bk.body!.data!.id}`, requester.cookie);
  return { bookingId: bk.body!.data!.id, roomId: room.body!.data!.id };
}
