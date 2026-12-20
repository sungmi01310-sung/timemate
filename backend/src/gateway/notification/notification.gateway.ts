import type { OnModuleDestroy } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, type OnGatewayInit } from '@nestjs/websockets';
import type { Server } from 'socket.io';
import { NotificationEvents } from '../../service/notification/notification.events.js';
import type { SocketData } from '../../type/chat.type.js';
import type { NotificationServerToClientEvents } from '../../type/notification-socket.type.js';

type NotificationServer = Server<Record<string, never>, NotificationServerToClientEvents, Record<string, never>, SocketData>;

const userRoom = (memberId: number) => `user:${memberId}`;

/**
 * 알림 Gateway — 채팅과 같은 Socket.IO 서버·연결·쿠키 인증을 그대로 쓴다 (새 연결·새 라이브러리 없음).
 * 연결 인증과 user:{memberId} 방 입장은 ChatGateway 가 한다. 방 이름은 서버가 정한 memberId 로만 만들어지므로
 * 다른 회원의 개인 알림을 받을 수 없다.
 *
 * 클라이언트가 보내는 이벤트는 받지 않는다 (알림 생성·읽음은 REST 에서만).
 * NotificationService 가 MySQL 저장에 성공한 뒤 발행한 이벤트를 본인 방에 전달만 한다.
 * 전달에 실패해도 알림은 DB 에 있고, 클라이언트는 재연결 시 REST 로 다시 조회한다.
 */
@WebSocketGateway()
export class NotificationGateway implements OnGatewayInit, OnModuleDestroy {
  @WebSocketServer() server: NotificationServer;

  private readonly unsubscribers: (() => void)[] = [];

  constructor(private readonly events: NotificationEvents) {}

  afterInit() {
    const to = (memberId: number) => this.server.to(userRoom(memberId));
    const on = this.unsubscribers;
    on.push(
      this.events.on('created', (e) => {
        to(e.memberId).emit('notification:new', { notification: e.notification, unreadCount: e.unreadCount });
        to(e.memberId).emit('notification:unread-count', { unreadCount: e.unreadCount });
      }),
    );
    on.push(
      this.events.on('read', (e) => {
        to(e.memberId).emit('notification:read', { id: e.id, unreadCount: e.unreadCount });
        to(e.memberId).emit('notification:unread-count', { unreadCount: e.unreadCount });
      }),
    );
    on.push(
      this.events.on('readAll', (e) => {
        to(e.memberId).emit('notification:read-all', { unreadCount: e.unreadCount });
        to(e.memberId).emit('notification:unread-count', { unreadCount: e.unreadCount });
      }),
    );
    on.push(
      this.events.on('deleted', (e) => {
        to(e.memberId).emit('notification:deleted', { id: e.id, unreadCount: e.unreadCount });
        to(e.memberId).emit('notification:unread-count', { unreadCount: e.unreadCount });
      }),
    );
  }

  onModuleDestroy() {
    for (const off of this.unsubscribers) off();
  }
}
