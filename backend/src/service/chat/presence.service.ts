import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import type { RedisClientType } from 'redis';
import { REDIS_CLIENT } from '../../module/redis/redis.constants.js';
import {
  PRESENCE_LAST_SEEN_TTL_SECONDS,
  PRESENCE_SOCKET_TTL_MS,
} from '../../config/chat.constants.js';

const socketsKey = (memberId: number) => `presence:sock:${memberId}`;
const seenKey = (memberId: number) => `presence:seen:${memberId}`;
const MEMBERS_KEY = 'presence:members';

export interface OfflineChange {
  memberId: number;
  lastSeenAt: Date;
}

/**
 * 접속 상태 (STEP 14 — Redis 기반, 서버 여러 대·여러 탭·비정상 종료 고려)
 *
 * Redis 구조
 *   presence:sock:{memberId}   ZSET  member = "{serverId}|{socketId}", score = 만료 시각(ms)
 *   presence:members           SET   접속 기록이 있는 회원 (만료 정리 대상)
 *   presence:seen:{memberId}   STRING 마지막으로 접속이 끊긴 시각(ms), 30일
 *
 * - 연결마다 항목 1개. 회원의 "살아 있는 항목"(score > 지금)이 1개 이상이면 온라인.
 *   탭 하나를 닫아도 다른 탭·기기 항목이 남아 있으면 온라인 그대로다.
 * - 각 서버는 자기 소켓 항목의 만료 시각을 주기적으로 늘린다(heartbeat).
 *   서버가 비정상 종료돼 disconnect 처리를 못 해도 항목은 TTL 뒤 만료되고, 다른 서버의 정리(sweep)가 오프라인을 알린다.
 * - Redis 에 닿지 못하면 이 서버에 연결된 소켓 수(메모리)로 판단한다 (다른 서버 연결은 모름 → 실제보다 오프라인으로 보일 수 있음).
 *   접속 상태는 표시용이라 인증·거래 판단에 쓰지 않는다.
 */
@Injectable()
export class PresenceService {
  private readonly logger = new Logger('Presence');
  readonly serverId = `${hostname()}:${process.pid}:${randomBytes(3).toString('hex')}`;
  /** 이 서버에 연결된 소켓 (heartbeat 대상, Redis 장애 시 판단 근거) */
  private readonly local = new Map<number, Set<string>>();
  private redisDownLogged = false;

  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClientType) {}

  private entry = (socketId: string) => `${this.serverId}|${socketId}`;

  private async tryRedis<T>(
    label: string,
    fn: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      const r = await fn();
      if (this.redisDownLogged) {
        this.redisDownLogged = false;
        this.logger.log(
          'Redis 복구 — 접속 상태를 다시 Redis 기준으로 관리합니다',
        );
      }
      return r;
    } catch (e) {
      if (!this.redisDownLogged) {
        this.redisDownLogged = true;
        this.logger.warn(
          `Redis 접속 상태 ${label} 실패 → 이 서버 기준으로 대체: ${(e as Error).message}`,
        );
      }
      return undefined;
    }
  }

  /** 지금 살아 있는 연결 수 (동시 접속 제한 판단) */
  async liveCount(memberId: number) {
    const n = await this.tryRedis('count', () =>
      this.redis.zCount(socketsKey(memberId), Date.now(), '+inf'),
    );
    return n ?? this.local.get(memberId)?.size ?? 0;
  }

  /** 연결 등록 — 이 회원의 첫 연결(0 → 1)이면 true */
  async connect(memberId: number, socketId: string) {
    const set = this.local.get(memberId) ?? new Set<string>();
    set.add(socketId);
    this.local.set(memberId, set);
    const now = Date.now();
    const replies = await this.tryRedis('connect', () =>
      this.redis
        .multi()
        .zRemRangeByScore(socketsKey(memberId), '-inf', now)
        .zAdd(socketsKey(memberId), {
          score: now + PRESENCE_SOCKET_TTL_MS,
          value: this.entry(socketId),
        })
        .zCard(socketsKey(memberId))
        .sAdd(MEMBERS_KEY, String(memberId))
        .exec(),
    );
    if (!replies) return set.size === 1;
    return Number(replies[2]) === 1;
  }

  /** 연결 해제 — 이 회원의 마지막 연결(1 → 0)이면 offline 정보 */
  async disconnect(
    memberId: number,
    socketId: string,
  ): Promise<OfflineChange | null> {
    const set = this.local.get(memberId);
    set?.delete(socketId);
    if (set && set.size === 0) this.local.delete(memberId);
    const now = Date.now();
    const replies = await this.tryRedis('disconnect', () =>
      this.redis
        .multi()
        .zRem(socketsKey(memberId), this.entry(socketId))
        .zRemRangeByScore(socketsKey(memberId), '-inf', now)
        .zCard(socketsKey(memberId))
        .exec(),
    );
    const offline = replies
      ? Number(replies[0]) === 1 && Number(replies[2]) === 0
      : !this.local.has(memberId);
    if (!offline) return null;
    await this.markOffline(memberId, now);
    return { memberId, lastSeenAt: new Date(now) };
  }

  private async markOffline(memberId: number, at: number) {
    await this.tryRedis('seen', () =>
      this.redis
        .multi()
        .set(seenKey(memberId), String(at), {
          EX: PRESENCE_LAST_SEEN_TTL_SECONDS,
        })
        .sRem(MEMBERS_KEY, String(memberId))
        .exec(),
    );
  }

  /** 이 서버 소켓들의 만료 시각 연장 (주기 실행) */
  async heartbeat() {
    if (this.local.size === 0) return;
    const score = Date.now() + PRESENCE_SOCKET_TTL_MS;
    await this.tryRedis('heartbeat', async () => {
      const multi = this.redis.multi();
      for (const [memberId, sockets] of this.local) {
        // 만료돼 지워졌던 항목도 다시 넣는다 (Redis 재시작·일시 장애 뒤 복구)
        for (const id of sockets)
          multi.zAdd(socketsKey(memberId), { score, value: this.entry(id) });
        multi.sAdd(MEMBERS_KEY, String(memberId));
      }
      await multi.exec();
    });
  }

  /**
   * 만료된 항목 정리 (주기 실행, 모든 서버가 해도 안전)
   * 항목을 실제로 지운 서버만 결과를 받으므로 같은 오프라인을 여러 서버가 중복으로 알리지 않는다.
   */
  async sweep(): Promise<OfflineChange[]> {
    const now = Date.now();
    const ids = await this.tryRedis('sweep', () =>
      this.redis.sMembers(MEMBERS_KEY),
    );
    if (!ids?.length) return [];
    const changes: OfflineChange[] = [];
    for (const raw of ids) {
      const memberId = Number(raw);
      const replies = await this.tryRedis('sweep', () =>
        this.redis
          .multi()
          .zRemRangeByScore(socketsKey(memberId), '-inf', now)
          .zCard(socketsKey(memberId))
          .exec(),
      );
      if (!replies) return changes;
      const removed = Number(replies[0]);
      const left = Number(replies[1]);
      if (left === 0) {
        if (removed > 0) {
          await this.markOffline(memberId, now);
          changes.push({ memberId, lastSeenAt: new Date(now) });
        } else
          await this.tryRedis('sweep', () =>
            this.redis.sRem(MEMBERS_KEY, String(memberId)),
          );
      }
    }
    return changes;
  }

  /** 여러 회원의 온라인 여부 */
  async onlineMap(memberIds: number[]) {
    const ids = [...new Set(memberIds)];
    const result = new Map<number, boolean>();
    if (ids.length === 0) return result;
    const now = Date.now();
    const counts = await this.tryRedis('read', () => {
      const multi = this.redis.multi();
      for (const id of ids) multi.zCount(socketsKey(id), now, '+inf');
      return multi.exec();
    });
    ids.forEach((id, i) =>
      result.set(id, counts ? Number(counts[i]) > 0 : this.local.has(id)),
    );
    return result;
  }

  async isOnline(memberId: number) {
    return (await this.onlineMap([memberId])).get(memberId) ?? false;
  }

  /** 마지막 접속 종료 시각 (없으면 null) */
  async lastSeen(memberId: number) {
    const v = await this.tryRedis('seen', () =>
      this.redis.get(seenKey(memberId)),
    );
    return v ? new Date(Number(v)) : null;
  }

  /** 이 서버의 활성 연결·회원 수 (모니터링) */
  localStats() {
    let sockets = 0;
    for (const s of this.local.values()) sockets += s.size;
    return { members: this.local.size, sockets };
  }
}
