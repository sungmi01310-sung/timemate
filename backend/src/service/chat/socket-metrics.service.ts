import { Injectable } from '@nestjs/common';

type Counter =
  | 'connections'
  | 'disconnections'
  | 'authFailures'
  | 'connectionRejectedLimit'
  | 'messageRequests'
  | 'messageSaved'
  | 'messageDuplicate'
  | 'messageConflict'
  | 'messageFailed'
  | 'eventRateLimited'
  | 'adapterPublishErrors'
  | 'crossServerFallbacks'
  | 'presenceSweepOffline';

/**
 * 실시간 통신 지표 (STEP 14) — 이 서버 프로세스 기준, 재시작하면 0부터.
 * 메시지 본문·토큰·회원 정보는 담지 않는다. 숫자만.
 * ACK 지연은 최근 500건의 서버 처리 시간(이벤트 수신 → ack 반환)으로 p50·p95 를 계산한다.
 */
@Injectable()
export class SocketMetrics {
  private readonly startedAt = new Date();
  private readonly counters = new Map<Counter, number>();
  private readonly ackMs: number[] = [];
  private adapterStatus: () => {
    enabled: boolean;
    pub: boolean;
    sub: boolean;
  } = () => ({ enabled: false, pub: false, sub: false });

  /** main.ts 가 Redis adapter 연결 상태 조회 함수를 넣는다 */
  setAdapterStatus(fn: () => { enabled: boolean; pub: boolean; sub: boolean }) {
    this.adapterStatus = fn;
  }

  inc(name: Counter, by = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  recordAck(ms: number) {
    this.ackMs.push(ms);
    if (this.ackMs.length > 500) this.ackMs.shift();
  }

  private percentile(p: number) {
    if (this.ackMs.length === 0) return null;
    const sorted = [...this.ackMs].sort((a, b) => a - b);
    return (
      Math.round(
        sorted[
          Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
        ] * 10,
      ) / 10
    );
  }

  snapshot() {
    return {
      since: this.startedAt.toISOString(),
      counters: Object.fromEntries(this.counters),
      sendAckMs: {
        samples: this.ackMs.length,
        p50: this.percentile(50),
        p95: this.percentile(95),
      },
      redisAdapter: this.adapterStatus(),
    };
  }
}
