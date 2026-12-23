import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RedisClientType } from 'redis';
import { REDIS_CLIENT } from '../../module/redis/redis.constants.js';

/**
 * Redis 인증 상태 저장소 (학원 RedisService 재사용 + 확장)
 *
 * 키 설계 (실무처럼 콜론 체이닝)
 *   refresh:{memberId}:{sessionId}  → Refresh Token 의 SHA-256 해시 (원문 저장 X), TTL = 토큰 만료
 *   refresh-index:{memberId}        → 해당 회원의 세션 ID 집합 (전체 로그아웃용)
 *   blacklist:{jti}                 → 로그아웃된 Access Token, TTL = 토큰 남은 시간
 *   reset:{tokenHash}               → 비밀번호 재설정 대상 memberId, TTL 30분, 일회용
 *   reset-member:{memberId}         → 회원의 최신 재설정 토큰 해시 (이전 토큰 무효화용)
 *   rate:{scope}:{key}              → 요청/실패 횟수 카운터
 *   oauth:state:{stateHash}         → 소셜 로그인 요청 1건의 상태 (공급자·모드·PKCE·nonce), TTL 10분, 일회용 (STEP 13)
 *   oauth:signup:{ticketHash}       → 소셜 신규 가입 대기 정보 (공급자 ID·인증된 이메일·이름), TTL 15분 (STEP 13)
 *
 * Redis 장애 시: 모든 메서드가 503 을 던진다 → 인증을 "통과"시키지 않는다 (fail-closed)
 */
@Injectable()
export class RedisService {
  private readonly logger = new Logger(RedisService.name);
  private readonly REFRESH_PREFIX: string;
  private readonly BLACKLIST_PREFIX: string;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redisClient: RedisClientType,
    private readonly configService: ConfigService,
  ) {
    this.REFRESH_PREFIX = this.configService.get<string>(
      'REFRESH_PREFIX',
      'refresh:',
    );
    this.BLACKLIST_PREFIX = this.configService.get<string>(
      'BLACKLIST_PREFIX',
      'blacklist:',
    );
  }

  /** Redis 명령 실행 — 실패하면 503 */
  private async run<T>(label: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      this.logger.error(`Redis ${label} 실패: ${(error as Error).message}`);
      throw new ServiceUnavailableException(
        '인증 서버에 일시적인 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }
  }

  async ping() {
    return this.run('ping', () => this.redisClient.ping());
  }

  /* ── Refresh Token 세션 ─────────────────────────────── */

  private refreshKey = (memberId: number, sessionId: string) =>
    `${this.REFRESH_PREFIX}${memberId}:${sessionId}`;
  private refreshIndexKey = (memberId: number) =>
    `${this.REFRESH_PREFIX.replace(/:$/, '')}-index:${memberId}`;

  /** 1. Refresh 세션 저장 (토큰 해시만 저장) */
  async setRefreshSession(
    memberId: number,
    sessionId: string,
    tokenHash: string,
    ttl: number,
  ) {
    await this.run('setRefreshSession', async () => {
      await this.redisClient
        .multi()
        .set(this.refreshKey(memberId, sessionId), tokenHash, { EX: ttl })
        .sAdd(this.refreshIndexKey(memberId), sessionId)
        .expire(this.refreshIndexKey(memberId), ttl, 'GT')
        .exec();
      // 인덱스가 처음 만들어진 경우 GT 조건으로는 만료가 설정되지 않으므로 보정
      const indexTtl = await this.redisClient.ttl(
        this.refreshIndexKey(memberId),
      );
      if (indexTtl < 0)
        await this.redisClient.expire(this.refreshIndexKey(memberId), ttl);
    });
  }

  /** 2. 저장된 Refresh 세션 해시 조회 */
  async getRefreshSession(memberId: number, sessionId: string) {
    return this.run('getRefreshSession', () =>
      this.redisClient.get(this.refreshKey(memberId, sessionId)),
    );
  }

  /** 3. 세션 하나 삭제 (로그아웃) */
  async deleteRefreshSession(memberId: number, sessionId: string) {
    await this.run('deleteRefreshSession', async () => {
      await this.redisClient
        .multi()
        .del(this.refreshKey(memberId, sessionId))
        .sRem(this.refreshIndexKey(memberId), sessionId)
        .exec();
    });
  }

  /** 4. 회원의 모든 세션 삭제 (비밀번호 재설정 시) */
  async deleteAllRefreshSessions(memberId: number) {
    await this.run('deleteAllRefreshSessions', async () => {
      const sessionIds = await this.redisClient.sMembers(
        this.refreshIndexKey(memberId),
      );
      const keys = sessionIds.map((sid) => this.refreshKey(memberId, sid));
      await this.redisClient.del([...keys, this.refreshIndexKey(memberId)]);
    });
  }

  /** 3-2. 현재 세션만 남기고 나머지 기기의 Refresh 세션 삭제 (STEP 10 "다른 기기 로그아웃") */
  async deleteOtherRefreshSessions(memberId: number, keepSessionId: string) {
    await this.run('deleteOtherRefreshSessions', async () => {
      const sessionIds = (
        await this.redisClient.sMembers(this.refreshIndexKey(memberId))
      ).filter((sid) => sid !== keepSessionId);
      if (!sessionIds.length) return;
      await this.redisClient
        .multi()
        .del(sessionIds.map((sid) => this.refreshKey(memberId, sid)))
        .sRem(this.refreshIndexKey(memberId), sessionIds)
        .exec();
    });
  }

  /** 3-3. 로그인 중인 기기(유효한 Refresh 세션) 수 — 만료된 세션 ID 는 인덱스에서 정리 */
  async countRefreshSessions(memberId: number) {
    return this.run('countRefreshSessions', async () => {
      const sessionIds = await this.redisClient.sMembers(
        this.refreshIndexKey(memberId),
      );
      if (!sessionIds.length) return 0;
      const values = await this.redisClient.mGet(
        sessionIds.map((sid) => this.refreshKey(memberId, sid)),
      );
      const stale = sessionIds.filter((_, i) => values[i] === null);
      if (stale.length)
        await this.redisClient.sRem(this.refreshIndexKey(memberId), stale);
      return sessionIds.length - stale.length;
    });
  }

  /* ── 회원 단위 Access Token 무효화 (STEP 10) ───────────── */

  /**
   * 이 시각(초) 이전에 발급된 그 회원의 Access Token 을 모두 거부한다 — 비밀번호 변경·다른 기기 로그아웃·탈퇴.
   * 다른 기기의 토큰 jti 를 몰라도 막을 수 있다. Access Token 수명(ttl)이 지나면 필요 없으므로 함께 만료.
   */
  /** 이 시각(epoch ms) 이전에 발급된 Access Token 거부 — Access Token 수명 동안만 유지 */
  async revokeTokensIssuedBefore(
    memberId: number,
    epochMs: number,
    ttl: number,
  ) {
    await this.run('revokeTokensIssuedBefore', () =>
      this.redisClient.set(`revoked-before:${memberId}`, String(epochMs), {
        EX: ttl,
      }),
    );
  }

  async getTokensRevokedBefore(memberId: number): Promise<number | null> {
    const v = await this.run('getTokensRevokedBefore', () =>
      this.redisClient.get(`revoked-before:${memberId}`),
    );
    return v ? Number(v) : null;
  }

  /* ── Access Token 블랙리스트 ─────────────────────────── */

  /** 5. 블랙리스트 등록 (학원 코드는 토큰 원문을 key 로 썼지만, 짧고 안전한 jti 를 사용) */
  async addToBlacklist(jti: string, ttl: number) {
    if (ttl <= 0) return;
    await this.run('addToBlacklist', () =>
      this.redisClient.set(`${this.BLACKLIST_PREFIX}${jti}`, '1', { EX: ttl }),
    );
  }

  /** 6. 블랙리스트 여부 */
  async isBlacklisted(jti: string) {
    const result = await this.run('isBlacklisted', () =>
      this.redisClient.exists(`${this.BLACKLIST_PREFIX}${jti}`),
    );
    return result === 1;
  }

  /* ── 비밀번호 재설정 토큰 ─────────────────────────────── */

  /** 7. 재설정 토큰 저장 — 같은 회원의 이전 토큰은 무효화 */
  async setPasswordResetToken(
    tokenHash: string,
    memberId: number,
    ttl: number,
  ) {
    await this.run('setPasswordResetToken', async () => {
      const previous = await this.redisClient.get(`reset-member:${memberId}`);
      const tx = this.redisClient.multi();
      if (previous) tx.del(`reset:${previous}`);
      tx.set(`reset:${tokenHash}`, String(memberId), { EX: ttl });
      tx.set(`reset-member:${memberId}`, tokenHash, { EX: ttl });
      await tx.exec();
    });
  }

  /** 8. 재설정 토큰 조회 (사용하지 않음 — 화면 진입 시 유효성 확인용) */
  async peekPasswordResetToken(tokenHash: string) {
    const value = await this.run('peekPasswordResetToken', () =>
      this.redisClient.get(`reset:${tokenHash}`),
    );
    return value ? Number(value) : null;
  }

  /** 9. 재설정 토큰 사용 — GETDEL 로 꺼내면서 삭제하므로 한 번만 사용 가능 */
  async consumePasswordResetToken(tokenHash: string) {
    const value = await this.run('consumePasswordResetToken', () =>
      this.redisClient.getDel(`reset:${tokenHash}`),
    );
    if (!value) return null;
    const memberId = Number(value);
    await this.run('clearResetMember', () =>
      this.redisClient.del(`reset-member:${memberId}`),
    );
    return memberId;
  }

  /* ── 요청 횟수 제한 ──────────────────────────────────── */

  /** 10. 카운터 증가 — 첫 증가 시에만 TTL 설정 (고정 윈도우) */
  async increment(key: string, ttl: number) {
    return this.run('increment', async () => {
      const [count] = (await this.redisClient
        .multi()
        .incr(`rate:${key}`)
        .expire(`rate:${key}`, ttl, 'NX')
        .exec()) as unknown as [number];
      return Number(count);
    });
  }

  async getCount(key: string) {
    const value = await this.run('getCount', () =>
      this.redisClient.get(`rate:${key}`),
    );
    return value ? Number(value) : 0;
  }

  async getTtl(key: string) {
    return this.run('getTtl', () => this.redisClient.ttl(`rate:${key}`));
  }

  async resetCount(key: string) {
    await this.run('resetCount', () => this.redisClient.del(`rate:${key}`));
  }

  /* ── OAuth 일회성 상태 (STEP 13) ─────────────────────── */
  // 키는 호출하는 쪽에서 원문 토큰이 아닌 SHA-256 해시로 만든다 (Redis 가 유출돼도 state·티켓을 재사용할 수 없게)

  /** JSON 값 저장 (TTL 필수) */
  async setJson(key: string, value: unknown, ttl: number) {
    await this.run('setJson', () =>
      this.redisClient.set(key, JSON.stringify(value), { EX: ttl }),
    );
  }

  /** JSON 값 조회 (삭제하지 않음) */
  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.run('getJson', () => this.redisClient.get(key));
    return raw ? (JSON.parse(raw) as T) : null;
  }

  /** JSON 값 꺼내면서 삭제 (GETDEL) — 동시에 두 번 요청해도 한 쪽만 값을 받는다 → 일회용 */
  async takeJson<T>(key: string): Promise<T | null> {
    const raw = await this.run('takeJson', () => this.redisClient.getDel(key));
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async deleteKey(key: string) {
    await this.run('deleteKey', () => this.redisClient.del(key));
  }
}
