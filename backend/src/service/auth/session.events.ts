import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';

export interface LogoutEvent {
  memberId: number;
  jti: string;
}

/**
 * 세션 이벤트 (Node 기본 EventEmitter)
 * 로그아웃 시 AuthService 가 발행 → ChatGateway 가 "그 토큰(jti)으로 연결된 소켓만" 끊는다.
 * 다른 브라우저·탭의 다른 로그인 세션은 유지된다.
 */
@Injectable()
export class SessionEvents {
  private readonly emitter = new EventEmitter();

  emitLogout(event: LogoutEvent) {
    this.emitter.emit('logout', event);
  }

  onLogout(listener: (event: LogoutEvent) => void) {
    this.emitter.on('logout', listener);
    return () => this.emitter.off('logout', listener);
  }
}
