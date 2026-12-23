import { Injectable } from '@nestjs/common';

type Counter =
  | 'requests'
  | 'succeeded'
  | 'failed'
  | 'idempotentReplays'
  | 'idempotencyConflicts'
  | 'txRetries'
  | 'deadlocks'
  | 'lockWaitTimeouts'
  | 'writeConflicts'
  | 'transactionConflicts'
  | 'insufficientBalance'
  | 'duplicateBlocked'
  | 'locks'
  | 'settlements'
  | 'refunds'
  | 'outboxRecorded'
  | 'outboxPublished'
  | 'outboxRetried'
  | 'outboxFailed'
  | 'outboxReclaimed';

const SAMPLES = 500;

/** 최근 N 개 표본의 p50/p95 (서버 프로세스별, 재시작 시 초기화) */
class Window {
  private readonly xs: number[] = [];
  add(ms: number) {
    this.xs.push(ms);
    if (this.xs.length > SAMPLES) this.xs.shift();
  }
  snapshot() {
    if (!this.xs.length) return { samples: 0, p50: null, p95: null, max: null };
    const s = [...this.xs].sort((a, b) => a - b);
    const at = (p: number) =>
      Math.round(
        s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] * 10,
      ) / 10;
    return { samples: s.length, p50: at(50), p95: at(95), max: at(100) };
  }
}

/**
 * 결제 지표 (STEP 15) — 숫자만 (회원·금액 상세 없음). GET /api/health/payments
 */
@Injectable()
export class PaymentMetrics {
  private readonly startedAt = new Date();
  private readonly counters = new Map<Counter, number>();
  private readonly latency = new Map<string, Window>();
  private readonly outboxLag = new Window();

  inc(name: Counter, by = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  recordLatency(operation: string, ms: number) {
    let w = this.latency.get(operation);
    if (!w) this.latency.set(operation, (w = new Window()));
    w.add(ms);
  }

  recordOutboxLag(ms: number) {
    this.outboxLag.add(ms);
  }

  snapshot() {
    return {
      since: this.startedAt.toISOString(),
      counters: Object.fromEntries(this.counters),
      latencyMs: Object.fromEntries(
        [...this.latency].map(([k, w]) => [k, w.snapshot()]),
      ),
      outboxLagMs: this.outboxLag.snapshot(),
    };
  }
}
