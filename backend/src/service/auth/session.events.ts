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

  /** 그 회원의 모든 소켓 끊기 (비밀번호 변경·다른 기기 로그아웃·탈퇴, STEP 10) */
  emitRevokeAll(event: { memberId: number; reason: 'PASSWORD_CHANGED' | 'OTHER_DEVICES' | 'WITHDRAWN' }) {
    this.emitter.emit('revoke-all', event);
  }

  onRevokeAll(listener: (event: { memberId: number; reason: 'PASSWORD_CHANGED' | 'OTHER_DEVICES' | 'WITHDRAWN' }) => void) {
    this.emitter.on('revoke-all', listener);
    return () => this.emitter.off('revoke-all', listener);
  }
}
