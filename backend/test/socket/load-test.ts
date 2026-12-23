/**
 * STEP 14 소켓 부하 측정 (로컬 개발 PC 기준 — 운영 성능 지표가 아님)
 *
 * 실행 (backend 폴더, Node 22.18+ 의 TypeScript 실행 사용):
 *   npm run build
 *   node test/socket/load-test.ts            # 10 / 50 / 100 연결
 *   node test/socket/load-test.ts 10 50      # 원하는 단계만
 *
 * 구성: 서버 2대(4002·4003) · 테스트 DB(timemate_test) · 테스트 Redis(6381)
 *  - 회원 1명당 소켓 5개 (서버1·서버2 번갈아 연결), 회원 2명씩 한 채팅방
 *  - 회원마다 1초 간격으로 10건 전송 (서비스 전송 제한 10건/10초 안에서)
 *  - 메시지 1건은 같은 방의 나머지 소켓 9개가 받아야 한다 (보낸 소켓은 ACK 로 받음)
 * 측정: 연결 성공률·연결 시간, ACK 지연 p50/p95, 처리량, 실패·중복·누락, 서버 CPU·메모리
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cpus, totalmem } from 'node:os';
import { PrismaClient } from '@prisma/client';
import type { Socket } from 'socket.io-client';
import {
  api,
  connect,
  createBookingRoom,
  createUser,
  emit,
  sleep,
  startServer,
  testDatabaseUrl,
  waitConnect,
  type ServerHandle,
  type TestUser,
  // @ts-ignore TS5097 — Node 가 TypeScript 를 직접 실행하므로 .ts 경로가 필요 (빌드 대상 아님)
} from './harness.ts';

const SOCKETS_PER_USER = 5;
const MESSAGES_PER_USER = 10;
const SEND_INTERVAL_MS = 1000;
const levels = process.argv.slice(2).map(Number).filter((n) => n > 0);
const LEVELS = levels.length ? levels : [10, 50, 100];

type Msg = { id: number; roomId: number; clientMessageId: string | null };

const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] * 10) / 10;
};

/** 서버 프로세스 CPU 누적 시간(초)·작업 집합(MB) — Windows Get-Process */
/** 비동기로 실행 — 동기 호출은 측정 클라이언트의 이벤트 루프를 막아 ACK 지연을 부풀린다 */
async function procStats(pids: number[]): Promise<Map<number, { cpu: number; mb: number }>> {
  const { stdout: out } = await promisify(execFile)('powershell', [
    '-NoProfile',
    '-Command',
    `Get-Process -Id ${pids.join(',')} | ForEach-Object { "$($_.Id) $($_.CPU) $($_.WorkingSet64)" }`,
  ]);
  const m = new Map<number, { cpu: number; mb: number }>();
  for (const line of out.trim().split(/\r?\n/)) {
    const [id, cpu, ws] = line.trim().split(/\s+/);
    m.set(Number(id), { cpu: Number(cpu), mb: Number(ws) / 1048576 });
  }
  return m;
}

async function main() {
  const prisma = new PrismaClient({ datasourceUrl: testDatabaseUrl() });
  const servers = await Promise.all([startServer(4002), startServer(4003)]);
  const pids = servers.map((s) => s.proc.pid!);
  const maxUsers = Math.ceil(Math.max(...LEVELS) / SOCKETS_PER_USER / 2) * 2;

  console.log(`환경: ${cpus()[0].model} · ${cpus().length} 논리코어 · RAM ${Math.round(totalmem() / 1073741824)}GB · Node ${process.version}`);
  console.log(`준비: 회원 ${maxUsers}명, 채팅방 ${maxUsers / 2}개 생성 중…`);
  const users: TestUser[] = [];
  for (let i = 0; i < maxUsers; i++) users.push(await createUser(servers[0], `ld${i}`));
  const rooms: number[] = [];
  for (let i = 0; i < maxUsers; i += 2) rooms.push((await createBookingRoom(servers[0], users[i], users[i + 1])).roomId);

  const results = [];
  try {
    for (const n of LEVELS) {
      const userCount = Math.ceil(n / SOCKETS_PER_USER);
      const active = users.slice(0, userCount % 2 ? userCount + 1 : userCount);
      const roomOf = (ui: number) => rooms[Math.floor(ui / 2)];

      // ── 1) 연결 ──
      const sockets: { s: Socket; ui: number }[] = [];
      const connectMs: number[] = [];
      let connFail = 0;
      const t0 = performance.now();
      await Promise.all(
        Array.from({ length: n }, async (_, k) => {
          const ui = k % active.length;
          const s = connect(servers[k % 2], active[ui].cookie);
          const start = performance.now();
          const r = await Promise.race([waitConnect(s), sleep(10_000).then(() => ({ ok: false }))]);
          if (r.ok) {
            connectMs.push(performance.now() - start);
            sockets.push({ s, ui });
          } else {
            connFail++;
            s.close();
          }
        }),
      );
      const connectWall = performance.now() - t0;
      await Promise.all(sockets.map(({ s, ui }) => emit(s, 'chat:join', { roomId: roomOf(ui) })));

      // ── 2) 수신 기록 ──
      const received = new Map<Socket, Map<string, number>>(); // 소켓별 clientMessageId → 받은 횟수
      const idToCid = new Map<number, string>();
      for (const { s } of sockets) {
        const got = new Map<string, number>();
        received.set(s, got);
        s.on('message:new', (m: Msg) => {
          const key = String(m.id);
          got.set(key, (got.get(key) ?? 0) + 1);
        });
      }

      // ── 3) 전송: 회원마다 1초에 1건씩, 회원의 소켓을 돌아가며 사용 ──
      const ackMs: number[] = [];
      let ackFail = 0;
      const failCodes: Record<string, number> = {};
      const sent: { id: number; s: Socket; ui: number }[] = [];
      const before = await procStats(pids);
      const wall0 = performance.now();
      const peakMb = Object.fromEntries(pids.map((p) => [p, before.get(p)?.mb ?? 0]));
      const sampler = setInterval(() => {
        procStats(pids).then(
          (st) => {
            for (const p of pids) peakMb[p] = Math.max(peakMb[p], st.get(p)?.mb ?? 0);
          },
          () => undefined, // 샘플 실패는 무시
        );
      }, 1000);
      const prefix = `ld${n}-${Date.now().toString(36)}`;
      await Promise.all(
        active.map(async (_, ui) => {
          const mine = sockets.filter((x) => x.ui === ui);
          if (!mine.length) return;
          for (let i = 0; i < MESSAGES_PER_USER; i++) {
            const { s } = mine[i % mine.length];
            const id = `${prefix}-${ui}-${i}`;
            const start = performance.now();
            const r = await emit<{ message: Msg }>(s, 'message:send', { roomId: roomOf(ui), content: `부하 ${i}`, clientMessageId: id });
            if (r.ok) {
              ackMs.push(performance.now() - start);
              idToCid.set(r.data.message.id, id);
              sent.push({ id: r.data.message.id, s, ui });
            } else {
              ackFail++;
              failCodes[r.code] = (failCodes[r.code] ?? 0) + 1;
            }
            await sleep(SEND_INTERVAL_MS + Math.random() * 50);
          }
        }),
      );
      const sendWall = performance.now() - wall0;
      await sleep(2000); // 늦게 오는 전달 대기
      clearInterval(sampler);
      const after = await procStats(pids);

      // ── 4) 검증: 같은 방의 다른 소켓 모두가 정확히 1번 받았는가 ──
      let expected = 0;
      let missing = 0;
      let duplicate = 0;
      for (const m of sent) {
        const room = roomOf(m.ui);
        for (const { s, ui } of sockets) {
          if (s === m.s || roomOf(ui) !== room) continue;
          expected++;
          const c = received.get(s)!.get(String(m.id)) ?? 0;
          if (c === 0) missing++;
          if (c > 1) duplicate += c - 1;
        }
      }
      const dbCount = await prisma.chatMessage.count({ where: { clientMessageId: { startsWith: prefix } } });
      const metrics = await api<{ sendAckMs: { p50: number; p95: number } }>(servers[0], 'GET', '/health/realtime', active[0].cookie);

      const cpuSec = pids.map((p) => (after.get(p)?.cpu ?? 0) - (before.get(p)?.cpu ?? 0));
      const wallSec = (performance.now() - wall0) / 1000;
      const row = {
        connections: n,
        members: active.length,
        connectOk: sockets.length,
        connectFail: connFail,
        connectSuccessRate: `${((sockets.length / n) * 100).toFixed(1)}%`,
        connectP50ms: pct(connectMs, 50),
        connectP95ms: pct(connectMs, 95),
        connectAllMs: Math.round(connectWall),
        messagesSent: sent.length + ackFail,
        ackOk: sent.length,
        ackFail,
        failCodes,
        ackP50ms: pct(ackMs, 50),
        ackP95ms: pct(ackMs, 95),
        ackMaxMs: pct(ackMs, 100),
        throughputMsgPerSec: Math.round((sent.length / (sendWall / 1000)) * 10) / 10,
        deliveriesExpected: expected,
        deliveriesPerSec: Math.round((expected - missing) / (sendWall / 1000)),
        missing,
        duplicate,
        dbSaved: dbCount,
        dbMatchesAck: dbCount === sent.length,
        serverCpuPercent: cpuSec.map((c) => Math.round((c / wallSec) * 1000) / 10), // 코어 1개 = 100%
        serverPeakMemMB: pids.map((p) => Math.round(peakMb[p])),
        serverReportedAck: metrics.body?.data?.sendAckMs,
      };
      results.push(row);
      console.log(JSON.stringify(row));

      for (const { s } of sockets) s.close();
      await sleep(11_000); // 전송 제한 창(10초) 비우기
    }
  } finally {
    await Promise.all(servers.map((s: ServerHandle) => s.stop()));
    await prisma.$disconnect();
  }
  console.log('\n=== 요약 ===');
  console.table(
    results.map((r) => ({
      연결: r.connections,
      성공률: r.connectSuccessRate,
      'ACK p50': r.ackP50ms,
      'ACK p95': r.ackP95ms,
      '처리량(건/s)': r.throughputMsgPerSec,
      '전달(건/s)': r.deliveriesPerSec,
      실패: r.ackFail,
      누락: r.missing,
      중복: r.duplicate,
      'DB=ACK': r.dbMatchesAck,
      'CPU%': r.serverCpuPercent.join('/'),
      'MB': r.serverPeakMemMB.join('/'),
    })),
  );
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

