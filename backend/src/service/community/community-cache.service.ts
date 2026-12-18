import { Inject, Injectable, Logger } from '@nestjs/common';
import type { RedisClientType } from 'redis';
import { REDIS_CLIENT } from '../../module/redis/redis.constants.js';

/**
 * 커뮤니티용 Redis 보조 기능 — 모두 "fail-open"
 *
 * 인증(RedisService)은 Redis 장애 시 503 으로 막지만(fail-closed),
 * 커뮤니티의 Redis 사용은 "있으면 좋은" 기능이므로 장애가 나도 글 읽기·쓰기는 계속 동작해야 한다.
 *   - 조회수 중복 방지  view:post:{postId}:{viewer}   → 실패하면 중복 방지 없이 카운트 (최악: 조회수 약간 과다)
 *   - 작성 빈도 제한    rate:community:{scope}:{id}  → 실패하면 제한을 건너뜀
 *   - 인기 글·태그 캐시 cache:community:*            → 실패하면 MySQL 에서 바로 계산
 * 최종 원본은 항상 MySQL 이다. (캐시에 쓰는 값은 MySQL 에서 계산한 결과의 사본일 뿐)
 */
@Injectable()
export class CommunityCacheService {
  private readonly logger = new Logger(CommunityCacheService.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClientType) {}

  private async safe<T>(label: string, fallback: T, fn: () => Promise<T>): Promise<T> {
    if (!this.redis.isReady) return fallback;
    try {
      return await fn();
    } catch (e) {
      this.logger.warn(`Redis ${label} 실패 — 건너뜀: ${(e as Error).message}`);
      return fallback;
    }
  }

  /** 처음 보는 조회면 true (Redis 장애 시에도 true → 조회수는 MySQL 에 기록) */
  markViewed(postId: number, viewerKey: string, ttl: number) {
    return this.safe('markViewed', true, async () => {
      const res = await this.redis.set(`view:post:${postId}:${viewerKey}`, '1', { NX: true, EX: ttl });
      return res === 'OK';
    });
  }

  /** 이미 limit 번 이상 했으면 true (Redis 장애 시 false → 제한 없이 통과) */
  isRateLimited(key: string, limit: number) {
    return this.safe('isRateLimited', false, async () => Number(await this.redis.get(`rate:community:${key}`)) >= limit);
  }

  /** 성공한 요청만 센다 — 입력 오류로 실패한 시도는 제한에 포함하지 않음 */
  hitRate(key: string, windowSeconds: number) {
    return this.safe('hitRate', undefined, async () => {
      const full = `rate:community:${key}`;
      const count = await this.redis.incr(full);
      if (count === 1) await this.redis.expire(full, windowSeconds);
    });
  }

  getJson<T>(key: string): Promise<T | null> {
    return this.safe('getJson', null, async () => {
      const raw = await this.redis.get(`cache:community:${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    });
  }

  setJson(key: string, value: unknown, ttl: number) {
    return this.safe('setJson', undefined, async () => {
      await this.redis.set(`cache:community:${key}`, JSON.stringify(value), { EX: ttl });
    });
  }

  /** 캐시 무효화 — 글 작성·수정·삭제·좋아요 등 MySQL 변경 직후 호출 */
  invalidate(...keys: string[]) {
    return this.safe('invalidate', undefined, async () => {
      if (keys.length) await this.redis.del(keys.map((k) => `cache:community:${k}`));
    });
  }
}
