import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { NotificationResponse } from '../../domain/response/notification.response.js';

/** 알림 실시간 이벤트 (NotificationService → NotificationGateway → user:{memberId} 방) */
export interface NotificationEventMap {
  created: { memberId: number; notification: NotificationResponse; unreadCount: number };
  read: { memberId: number; id: number; unreadCount: number };
  readAll: { memberId: number; unreadCount: number };
  deleted: { memberId: number; id: number; unreadCount: number };
}
export type NotificationEventName = keyof NotificationEventMap;

/**
 * 알림 이벤트 발행기 (TradeEvents·CommunityEvents 와 같은 Node 기본 EventEmitter 패턴)
 * MySQL 저장이 끝난 뒤에만 emit 한다. 전달이 실패해도 저장된 알림은 그대로이고,
 * 클라이언트는 재연결 시 REST(GET /notifications, /unread-count)로 다시 맞춘다.
 */
@Injectable()
export class NotificationEvents {
  private readonly emitter = new EventEmitter();

  emit<K extends NotificationEventName>(name: K, payload: NotificationEventMap[K]) {
    this.emitter.emit(name, payload);
  }

  on<K extends NotificationEventName>(name: K, listener: (payload: NotificationEventMap[K]) => void) {
    this.emitter.on(name, listener);
    return () => this.emitter.off(name, listener);
  }
}
