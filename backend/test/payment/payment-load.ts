/**
 * 결제 API 성능 측정 (STEP 15) — `node test/payment/payment-load.ts [pairs=40]`
 *
 * 로컬 PC · 서버 2대(4012·4013) · 테스트 DB(timemate_test) · 테스트 Redis(6381). 개발 DB 를 쓰지 않는다.
 * 측정 항목 (클라이언트가 잰 왕복 시간, ms):
 *   1) 확정(LOCK) / 완료 확인 / 정산(두 번째 완료 확인) / 취소(반환) — 서로 다른 거래를 동시에 처리
 *   2) 같은 거래 확정 경쟁 50건 — 승자 1건 + 나머지 409 응답 시간
 *   3) 서버 지표(/health/payments): 재시도·충돌·Outbox 지연
 * 결과는 이 PC 에서 이번에 측정한 값일 뿐이며 운영 환경 성능을 보장하지 않는다.
 */
// prettier-ignore
// @ts-ignore TS5097 — node 가 .ts 를 직접 실행하므로 확장자를 그대로 쓴다
import { createUser, nextSlot, startServer, testDatabaseUrl, type ServerHandle, type TestUser } from '../socket/harness.ts';
import { PrismaClient } from '@prisma/client';

const PAIRS = Number(process.argv[2] ?? 40);
const ORIGIN = 'http://localhost:3100';

async function call(
  s: ServerHandle,
  method: string,
  path: string,
  u: TestUser,
  body?: unknown,
) {
  const t = performance.now();
  const res = await fetch(s.api + path, {
    method,
    headers: {
      Origin: ORIGIN,
      'Content-Type': 'application/json',
      Cookie: u.cookie,
      'Idempotency-Key': `load-${crypto.randomUUID()}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as {
    data?: { id?: number };
    code?: string;
  } | null;
  return { status: res.status, ms: performance.now() - t, json };
}

function stats(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) =>
    s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
  return {
    n: s.length,
    p50: +q(50).toFixed(1),
    p95: +q(95).toFixed(1),
    max: +s[s.length - 1].toFixed(1),
  };
}

async function main() {
  const db = new PrismaClient({ datasourceUrl: testDatabaseUrl() });
  const [S1, S2] = await Promise.all([startServer(4012), startServer(4013)]);
  const pick = (i: number) => (i % 2 ? S2 : S1);
  try {
    // 준비: 거래 쌍 PAIRS 개 (ACCEPTED)
    const pairs: { p: TestUser; r: TestUser; id: number }[] = [];
    for (let i = 0; i < PAIRS; i++) {
      const [p, r] = await Promise.all([
        createUser(S1, 'lp'),
        createUser(S1, 'lr'),
      ]);
      const t = await call(S1, 'POST', '/talents', p, {
        title: `결제 부하 측정 ${i}`,
        category: 'dev',
        summary: '결제 부하 측정용 재능입니다',
        description:
          '결제 API 응답 시간을 측정하기 위한 테스트 재능입니다. 테스트 DB 에만 존재합니다.',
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
      });
      const bk = await call(S1, 'POST', '/bookings', r, {
        talentId: t.json!.data!.id,
        startAt: nextSlot(),
        message: '결제 부하 측정 신청입니다',
      });
      const id = bk.json!.data!.id!;
      await call(S1, 'PATCH', `/bookings/${id}/accept`, p);
      pairs.push({ p, r, id });
    }

    // 1) 확정 — PAIRS 건 동시
    const confirmRes = await Promise.all(
      pairs.map((x, i) =>
        call(pick(i), 'POST', `/bookings/${x.id}/confirm`, x.r),
      ),
    );
    // 절반은 취소(반환), 절반은 시작 시각을 과거로 옮겨 완료·정산 (테스트 DB 픽스처)
    const half = Math.floor(PAIRS / 2);
    const toCancel = pairs.slice(0, half);
    const toSettle = pairs.slice(half);
    const cancelRes = await Promise.all(
      toCancel.map((x, i) =>
        call(pick(i), 'PATCH', `/bookings/${x.id}/cancel`, x.r, {}),
      ),
    );
    for (const x of toSettle) {
      await db.$executeRaw`UPDATE tbl_booking SET startAt = startAt - INTERVAL 10 DAY, endAt = endAt - INTERVAL 10 DAY WHERE id = ${x.id}`;
    }
    const firstComplete = await Promise.all(
      toSettle.map((x, i) =>
        call(pick(i), 'POST', `/bookings/${x.id}/complete`, x.r),
      ),
    );
    const settleRes = await Promise.all(
      toSettle.map((x, i) =>
        call(pick(i + 1), 'POST', `/bookings/${x.id}/complete`, x.p),
      ),
    );

    // 2) 같은 거래 확정 경쟁 50건
    const [cp, cr] = await Promise.all([
      createUser(S1, 'cp'),
      createUser(S1, 'cr'),
    ]);
    const t = await call(S1, 'POST', '/talents', cp, {
      title: '결제 경쟁 측정',
      category: 'dev',
      summary: '결제 경쟁 측정용 재능입니다',
      description:
        '같은 거래에 확정 요청이 몰릴 때의 응답 시간을 측정하기 위한 테스트 재능입니다.',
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
    });
    const bk = await call(S1, 'POST', '/bookings', cr, {
      talentId: t.json!.data!.id,
      startAt: nextSlot(),
      message: '결제 경쟁 측정 신청입니다',
    });
    const cid = bk.json!.data!.id!;
    await call(S1, 'PATCH', `/bookings/${cid}/accept`, cp);
    const contention = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        call(pick(i), 'POST', `/bookings/${cid}/confirm`, cr),
      ),
    );

    await new Promise((r) => setTimeout(r, 2000)); // Outbox 잔여 발행
    const metrics = await Promise.all(
      [S1, S2].map((s) => call(s, 'GET', '/health/payments', cr)),
    );
    const okCount = (xs: { status: number }[]) =>
      xs.filter((x) => x.status === 200).length;

    const report = {
      environment: {
        pairs: PAIRS,
        servers: 2,
        db: 'timemate_test',
        node: process.version,
      },
      confirm: {
        ok: okCount(confirmRes),
        ...stats(confirmRes.map((x) => x.ms)),
      },
      cancelRefund: {
        ok: okCount(cancelRes),
        ...stats(cancelRes.map((x) => x.ms)),
      },
      completeFirst: {
        ok: okCount(firstComplete),
        ...stats(firstComplete.map((x) => x.ms)),
      },
      completeSettle: {
        ok: okCount(settleRes),
        ...stats(settleRes.map((x) => x.ms)),
      },
      contention50: {
        ok: okCount(contention),
        rejected: Object.fromEntries(
          [
            ...new Set(
              contention
                .filter((x) => x.status !== 200)
                .map((x) => `${x.status}:${x.json?.code}`),
            ),
          ].map((k) => [
            k,
            contention.filter((x) => `${x.status}:${x.json?.code}` === k)
              .length,
          ]),
        ),
        ...stats(contention.map((x) => x.ms)),
      },
      serverMetrics: metrics.map((m) => {
        const d = (
          m.json as unknown as {
            data: {
              counters: Record<string, number>;
              latencyMs: unknown;
              outboxLagMs: unknown;
            };
          }
        ).data;
        return {
          counters: d.counters,
          latencyMs: d.latencyMs,
          outboxLagMs: d.outboxLagMs,
        };
      }),
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await Promise.all([S1.stop(), S2.stop()]);
    await db.$disconnect();
  }
}

await main();
