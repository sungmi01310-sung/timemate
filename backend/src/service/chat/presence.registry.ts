import { Injectable } from '@nestjs/common';

/**
 * 접속 상태 — 회원별 연결된 소켓 수 (탭·브라우저 여러 개 고려)
 * 0 → 1 이 되면 온라인, 1 → 0 이 되면 오프라인으로 알린다.
 *
 * 서버 1대 기준 메모리 저장. 서버를 여러 대로 늘리면 Redis adapter + Redis 카운터로 바꿔야 한다 (docs/socket-events.md).
 */
@Injectable()
export class PresenceRegistry {
  private readonly counts = new Map<number, number>();

  /** 첫 연결이면 true */
  add(memberId: number) {
    const next = (this.counts.get(memberId) ?? 0) + 1;
    this.counts.set(memberId, next);
    return next === 1;
  }

  /** 마지막 연결이 끊기면 true */
  remove(memberId: number) {
    const next = (this.counts.get(memberId) ?? 0) - 1;
    if (next <= 0) {
      this.counts.delete(memberId);
      return true;
    }
    this.counts.set(memberId, next);
    return false;
  }

  isOnline(memberId: number) {
    return (this.counts.get(memberId) ?? 0) > 0;
  }
}
