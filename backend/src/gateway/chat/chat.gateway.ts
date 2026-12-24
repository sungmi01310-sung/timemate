import {
  HttpException,
  HttpStatus,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { ChatService } from '../../service/chat/chat.service.js';
import {
  PresenceService,
  type OfflineChange,
} from '../../service/chat/presence.service.js';
import { SocketMetrics } from '../../service/chat/socket-metrics.service.js';
import { toKstIso } from '../../common/util/kst-time.util.js';
import {
  SocketAuthError,
  SocketAuthService,
} from '../../service/chat/socket-auth.service.js';
import {
  TradeEvents,
  type TradeEventName,
  type TradeEventPayload,
} from '../../service/booking/trade.events.js';
import { SessionEvents } from '../../service/auth/session.events.js';
import { NotificationTriggers } from '../../service/notification/notification-triggers.service.js';
import {
  MAX_SOCKETS_PER_MEMBER,
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_SWEEP_MS,
  SOCKET_EVENT_LIMIT,
  SOCKET_EVENT_WINDOW_MS,
  TYPING_MIN_INTERVAL_MS,
} from '../../config/chat.constants.js';
import { ChatError, RETRYABLE } from '../../type/chat.type.js';
import type {
  ChatAck,
  ChatAckError,
  ChatErrorCode,
  ChatJoinedEvent,
  ClientToServerEvents,
  MessageNewEvent,
  ServerToClientEvents,
  SocketData,
} from '../../type/chat.type.js';
import { describeError } from '../../common/util/error-log.util.js';

type ChatServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
type ChatSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const chatRoom = (roomId: number) => `chat:${roomId}`;
const userRoom = (memberId: number) => `user:${memberId}`;

/** 실시간으로 채팅에 알릴 예약·거래 이벤트 */
const BOOKING_EVENTS: TradeEventName[] = [
  'booking.requested',
  'booking.accepted',
  'booking.rejected',
  'trade.confirmed',
  'trade.completionRequested',
  'trade.completed',
  'trade.cancelled',
  'trade.disputed',
];

/** 클라이언트가 보낸 roomId 검증 (형식만 — 권한은 서비스에서 DB 로 확인) */
function roomIdOf(payload: unknown): number {
  const roomId = (payload as { roomId?: unknown } | null)?.roomId;
  if (typeof roomId !== 'number' || !Number.isInteger(roomId) || roomId < 1) {
    throw new HttpException(
      '채팅방 정보가 올바르지 않아요.',
      HttpStatus.BAD_REQUEST,
    );
  }
  return roomId;
}

const ackError = (code: ChatErrorCode, message: string): ChatAckError => ({
  ok: false,
  code,
  message,
  retryable: RETRYABLE[code],
});

function toAckError(e: unknown): ChatAckError {
  if (e instanceof SocketAuthError) return ackError(e.code, e.message);
  if (e instanceof ChatError) return ackError(e.code, e.message);
  // DB 오류 — 내부 내용(쿼리·테이블)은 사용자에게 보내지 않는다
  if (
    e instanceof Prisma.PrismaClientKnownRequestError ||
    e instanceof Prisma.PrismaClientUnknownRequestError ||
    e instanceof Prisma.PrismaClientInitializationError
  ) {
    return ackError(
      'DATABASE_ERROR',
      '일시적으로 저장소에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
    );
  }
  if (e instanceof HttpException) {
    const status = e.getStatus();
    const code: ChatErrorCode =
      status === 400
        ? 'VALIDATION'
        : status === 404 || status === 403
          ? 'NOT_FOUND'
          : status === 409
            ? 'ROOM_CLOSED'
            : status === 429
              ? 'RATE_LIMITED'
              : status === 401
                ? 'UNAUTHENTICATED'
                : 'INTERNAL';
    return ackError(
      code,
      status >= 500
        ? '일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요.'
        : e.message,
    );
  }
  return ackError(
    'INTERNAL',
    '일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
  );
}

/**
 * 채팅 Gateway (학원 ChatGateway 패턴: @WebSocketGateway · @SubscribeMessage · client.join · server.to().emit)
 *
 * 학원 코드와 다른 점
 * - 연결 시 JWT(HttpOnly 쿠키) 인증. 보낸 사람 id 는 socket.data.memberId(서버가 넣은 값)만 쓴다.
 * - 이벤트마다 토큰 만료와 참여자 여부를 다시 확인한다.
 * - 메시지는 ChatService 가 DB 에 저장한 "뒤에" emit 한다. 저장 실패는 ack 로 실패만 알린다.
 * - 거래(코인) 로직은 없다. TradeEvents(커밋 후 발행)를 구독해 알리기만 한다.
 *
 * CORS·Origin 검사는 main.ts 의 ChatIoAdapter 에서 WEB_ORIGIN 으로 설정한다.
 */
@WebSocketGateway()
export class ChatGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy
{
  @WebSocketServer() server: ChatServer;

  private readonly logger = new Logger('ChatGateway');
  private readonly unsubscribers: (() => void)[] = [];
  private readonly timers: ReturnType<typeof setInterval>[] = [];

  constructor(
    private readonly chatService: ChatService,
    private readonly socketAuth: SocketAuthService,
    private readonly presence: PresenceService,
    private readonly metrics: SocketMetrics,
    private readonly tradeEvents: TradeEvents,
    private readonly sessionEvents: SessionEvents,
    private readonly notificationTriggers: NotificationTriggers,
  ) {}

  // ───────────────────────── 연결 ─────────────────────────

  afterInit(server: ChatServer) {
    // 연결 전 인증 미들웨어 — 실패하면 연결 자체가 거절된다 (클라이언트 connect_error, err.data.code)
    server.use((socket, next) => {
      const reject = (code: ChatErrorCode, message: string) => {
        const err = new Error(message) as Error & {
          data: { code: ChatErrorCode; retryable: boolean };
        };
        err.data = { code, retryable: RETRYABLE[code] };
        next(err);
      };
      this.socketAuth
        .authenticate(socket.handshake.headers.cookie)
        .then(async (auth) => {
          // 회원 1명의 동시 연결 상한 (탭·기기 합계, 서버 여러 대 공통 — Redis 기준)
          if (
            (await this.presence.liveCount(auth.memberId)) >=
            MAX_SOCKETS_PER_MEMBER
          ) {
            this.metrics.inc('connectionRejectedLimit');
            return reject(
              'RATE_LIMITED',
              '동시에 연결된 창이 너무 많아요. 사용하지 않는 창을 닫아 주세요.',
            );
          }
          socket.data.memberId = auth.memberId;
          socket.data.jti = auth.jti;
          socket.data.exp = auth.exp;
          socket.data.lastTypingAt = 0;
          socket.data.connId = randomBytes(4).toString('hex');
          socket.data.seq = 0;
          socket.data.evWindowStart = Date.now();
          socket.data.evCount = 0;
          next();
        })
        .catch((e: unknown) => {
          this.metrics.inc('authFailures');
          const ack = toAckError(e);
          reject(ack.code, ack.message);
        });
    });

    for (const name of BOOKING_EVENTS) {
      this.unsubscribers.push(
        this.tradeEvents.on(name, (p) => void this.onBookingEvent(name, p)),
      );
    }
    this.unsubscribers.push(
      this.tradeEvents.on('wallet.updated', (p) => this.onWalletEvent(p)),
    );
    this.unsubscribers.push(
      this.sessionEvents.onLogout(
        (e) => void this.disconnectToken(e.memberId, e.jti),
      ),
    );
    this.unsubscribers.push(
      this.sessionEvents.onRevokeAll(
        (e) => void this.disconnectMember(e.memberId, e.reason === 'WITHDRAWN'),
      ),
    );

    // 접속 상태: 내 소켓 항목 연장 + 비정상 종료된 서버의 만료 항목 정리 (STEP 14)
    const heartbeat = setInterval(
      () => void this.presence.heartbeat(),
      PRESENCE_HEARTBEAT_MS,
    );
    const sweep = setInterval(
      () => void this.sweepPresence(),
      PRESENCE_SWEEP_MS,
    );
    heartbeat.unref();
    sweep.unref();
    this.timers.push(heartbeat, sweep);
  }

  onModuleDestroy() {
    for (const off of this.unsubscribers) off();
    for (const t of this.timers) clearInterval(t);
  }

  async handleConnection(client: ChatSocket) {
    const memberId = client.data.memberId;
    this.metrics.inc('connections');
    await client.join(userRoom(memberId));
    // 끊기기 직전(아직 방 목록이 남아 있을 때) 상대 화면의 "입력 중"을 지운다
    client.on('disconnecting', () => {
      for (const room of client.rooms) {
        if (room.startsWith('chat:'))
          client.to(room).emit('typing:updated', {
            roomId: Number(room.slice(5)),
            memberId,
            typing: false,
          });
      }
    });
    if (await this.presence.connect(memberId, client.id))
      await this.broadcastPresence(memberId, true, null);
  }

  async handleDisconnect(client: ChatSocket) {
    const memberId = client.data.memberId;
    if (!memberId) return;
    this.metrics.inc('disconnections');
    const offline = await this.presence.disconnect(memberId, client.id);
    if (offline)
      await this.broadcastPresence(memberId, false, offline.lastSeenAt);
  }

  private async sweepPresence() {
    try {
      const changes: OfflineChange[] = await this.presence.sweep();
      for (const c of changes) {
        this.metrics.inc('presenceSweepOffline');
        await this.broadcastPresence(c.memberId, false, c.lastSeenAt);
      }
    } catch (e) {
      this.logger.warn(`presence sweep failed: ${describeError(e)}`);
    }
  }

  /** 접속 상태는 함께 채팅방이 있는 상대에게만 보낸다 (전체 broadcast 없음) */
  private async broadcastPresence(
    memberId: number,
    online: boolean,
    lastSeenAt: Date | null,
  ) {
    try {
      const others = await this.chatService.counterpartIds(memberId);
      if (others.length)
        this.server.to(others.map(userRoom)).emit('presence:updated', {
          memberId,
          online,
          lastSeenAt: lastSeenAt ? toKstIso(lastSeenAt) : null,
        });
    } catch (e) {
      this.logger.warn(`presence broadcast failed: ${describeError(e)}`);
    }
  }

  /**
   * 회원의 소켓 목록 — Redis adapter 로 모든 서버에서 모은다.
   * Redis 장애·다른 서버 무응답이면 이 서버 소켓만이라도 처리한다 (다른 서버 소켓은 그 서버의 이벤트별 만료 검사가 막는다).
   */
  private async socketsOf(memberId: number) {
    try {
      return await this.server.in(userRoom(memberId)).fetchSockets();
    } catch (e) {
      this.metrics.inc('crossServerFallbacks');
      this.logger.warn(
        `서버 간 소켓 조회 실패 → 이 서버만 처리: ${describeError(e)}`,
      );
      return this.server.local.in(userRoom(memberId)).fetchSockets();
    }
  }

  /** 그 회원의 소켓 중 하나라도 이 채팅방 화면에 들어와 있는지 (채팅 알림 생략 판단 — STEP 11) */
  private async isViewingRoom(memberId: number, roomId: number) {
    const sockets = await this.socketsOf(memberId);
    return sockets.some((s) => s.rooms.has(chatRoom(roomId)));
  }

  /** 로그아웃한 토큰(jti)으로 연결된 소켓만 끊는다 (다른 서버에 붙은 소켓 포함) */
  private async disconnectToken(memberId: number, jti: string) {
    const sockets = await this.socketsOf(memberId);
    for (const s of sockets) {
      if (s.data.jti === jti) {
        s.emit('chat:error', {
          code: 'UNAUTHENTICATED',
          message: '로그아웃되었습니다.',
        });
        s.disconnect(true);
      }
    }
  }

  /**
   * 그 회원의 모든 소켓을 끊는다 (STEP 10).
   * 비밀번호 변경·다른 기기 로그아웃: AUTH_EXPIRED → 클라이언트가 refresh 를 시도 → 현재 기기만 성공해 다시 연결되고 다른 기기는 로그아웃
   * 탈퇴: UNAUTHENTICATED
   */
  private async disconnectMember(memberId: number, withdrawn: boolean) {
    const sockets = await this.socketsOf(memberId);
    for (const s of sockets) {
      s.emit(
        'chat:error',
        withdrawn
          ? { code: 'UNAUTHENTICATED', message: '탈퇴한 계정입니다.' }
          : { code: 'AUTH_EXPIRED', message: '보안을 위해 다시 연결합니다.' },
      );
      s.disconnect(true);
    }
  }

  /**
   * 모든 이벤트 공통 — 토큰 만료 확인, 연결별 빈도 제한, 예외 → ack 에러 변환
   * 만료되면 AUTH_EXPIRED 를 알리고 연결을 끊는다 → 클라이언트가 refresh 후 재연결
   * 로그에는 Correlation ID(연결id#일련번호)만 남기고 메시지 본문·토큰은 남기지 않는다.
   */
  private async guard<T>(
    client: ChatSocket,
    event: string,
    fn: (memberId: number) => Promise<T>,
    opts: { limited?: boolean } = {},
  ): Promise<ChatAck<T>> {
    const cid = `${client.data.connId}#${++client.data.seq}`;
    if (Date.now() >= client.data.exp * 1000) {
      const message = '로그인이 만료되었습니다.';
      client.emit('chat:error', { code: 'AUTH_EXPIRED', message });
      setTimeout(() => client.disconnect(true), 0);
      return ackError('AUTH_EXPIRED', message);
    }
    if (opts.limited !== false) {
      const now = Date.now();
      if (now - client.data.evWindowStart > SOCKET_EVENT_WINDOW_MS) {
        client.data.evWindowStart = now;
        client.data.evCount = 0;
      }
      if (++client.data.evCount > SOCKET_EVENT_LIMIT) {
        this.metrics.inc('eventRateLimited');
        return ackError(
          'RATE_LIMITED',
          '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
        );
      }
    }
    try {
      return { ok: true, data: await fn(client.data.memberId) };
    } catch (e) {
      const ack = toAckError(e);
      if (ack.code === 'INTERNAL' || ack.code === 'DATABASE_ERROR') {
        this.logger.error(
          `[${cid}] ${event} 실패 member=${client.data.memberId}: ${describeError(e)}`,
        );
      }
      return ack;
    }
  }

  // ───────────────────────── 방 입장·퇴장 ─────────────────────────

  @SubscribeMessage('chat:join')
  join(@ConnectedSocket() client: ChatSocket, @MessageBody() payload: unknown) {
    return this.guard(client, 'chat:join', async (memberId) => {
      const roomId = roomIdOf(payload);
      const detail = await this.chatService.roomDetail(roomId, memberId); // 참여자가 아니면 404
      await client.join(chatRoom(roomId));
      const joined: ChatJoinedEvent = {
        roomId,
        lastMessageId: detail.lastMessage?.id ?? null,
        counterpartOnline: detail.counterpartOnline,
        counterpartLastReadMessageId: detail.counterpartLastReadMessageId,
        counterpartLastSeenAt: detail.counterpartLastSeenAt,
      };
      client.emit('chat:joined', joined);
      return joined;
    });
  }

  @SubscribeMessage('chat:leave')
  leave(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    return this.guard(client, 'chat:leave', async (memberId) => {
      const roomId = roomIdOf(payload);
      await client.leave(chatRoom(roomId));
      client
        .to(chatRoom(roomId))
        .emit('typing:updated', { roomId, memberId, typing: false });
      return { roomId };
    });
  }

  // ───────────────────────── 메시지 ─────────────────────────

  @SubscribeMessage('message:send')
  async send(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    const started = performance.now();
    this.metrics.inc('messageRequests');
    const ack = await this.guard(client, 'message:send', async (memberId) => {
      const roomId = roomIdOf(payload);
      const body = payload as { content?: unknown; clientMessageId?: unknown; attachmentId?: unknown };
      // DB 저장이 끝난 뒤에만 아래로 진행한다 (실패하면 예외 → ack 실패, 상대에게는 아무것도 보내지 않음)
      const { message, duplicate } = await this.chatService.send(
        memberId,
        roomId,
        body.content,
        body.clientMessageId,
        body.attachmentId,
      );
      const forSender = this.chatService.toMessage(message, memberId);

      if (!duplicate) {
        // 방에 들어와 있는 소켓 (상대 + 내 다른 탭). 보낸 탭은 ack 로 받으므로 제외
        client
          .to(chatRoom(roomId))
          .emit('message:new', this.chatService.toMessage(message, -1));
        client.emit('typing:updated', { roomId, memberId, typing: false });
        client
          .to(chatRoom(roomId))
          .emit('typing:updated', { roomId, memberId, typing: false });
        // 목록 행·안 읽은 수 갱신은 ACK 를 기다리게 하지 않는다 (실패해도 메시지는 이미 저장됨)
        void this.pushRoomUpdate(roomId);
        // STEP 11 — 저장된 메시지에 대해서만 알림. 그 방을 보고 있는 상대에게는 만들지 않는다 (실패해도 메시지 전송에는 영향 없음)
        this.notificationTriggers.chatMessage(
          roomId,
          memberId,
          message.type === 'IMAGE' ? message.content || '사진을 보냈어요.' : message.content,
          (id) => this.isViewingRoom(id, roomId),
        );
      }
      return { message: forSender, duplicate };
    });
    if (ack.ok)
      this.metrics.inc(
        ack.data.duplicate ? 'messageDuplicate' : 'messageSaved',
      );
    else
      this.metrics.inc(
        ack.code === 'MESSAGE_CONFLICT' ? 'messageConflict' : 'messageFailed',
      );
    this.metrics.recordAck(performance.now() - started);
    return ack;
  }

  @SubscribeMessage('message:read')
  read(@ConnectedSocket() client: ChatSocket, @MessageBody() payload: unknown) {
    return this.guard(client, 'message:read', async (memberId) => {
      const roomId = roomIdOf(payload);
      const result = await this.chatService.read(
        memberId,
        roomId,
        (payload as { lastReadMessageId?: unknown }).lastReadMessageId,
      );
      if (result.changed && result.lastReadMessageId !== null) {
        // 상대 화면의 "읽음" 표시 + 내 다른 탭의 안 읽은 수
        this.server.to(chatRoom(roomId)).emit('message:read', {
          roomId,
          memberId,
          lastReadMessageId: result.lastReadMessageId,
        });
        await this.pushRoomUpdate(roomId, [memberId]);
      }
      return {
        lastReadMessageId: result.lastReadMessageId,
        unreadTotal: result.unreadTotal,
      };
    });
  }

  // ───────────────────────── 입력 중 (DB 저장 안 함) ─────────────────────────

  @SubscribeMessage('typing:start')
  typingStart(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    return this.typing(client, payload, true);
  }

  @SubscribeMessage('typing:stop')
  typingStop(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    return this.typing(client, payload, false);
  }

  private async typing(client: ChatSocket, payload: unknown, typing: boolean) {
    // 입력 중은 자체 간격 제한(1초)이 있어 공통 빈도 제한에서 뺀다
    const result = await this.guard(
      client,
      typing ? 'typing:start' : 'typing:stop',
      (memberId) => {
        const roomId = roomIdOf(payload);
        // 방에 입장(chat:join 에서 참여자 확인)한 소켓만 보낼 수 있다
        if (!client.rooms.has(chatRoom(roomId)))
          throw new HttpException(NOT_JOINED, HttpStatus.NOT_FOUND);
        const now = Date.now();
        if (typing && now - client.data.lastTypingAt < TYPING_MIN_INTERVAL_MS)
          return Promise.resolve(false);
        if (typing) client.data.lastTypingAt = now;
        client
          .to(chatRoom(roomId))
          .emit('typing:updated', { roomId, memberId, typing });
        return Promise.resolve(true);
      },
      { limited: false },
    );
    return result;
  }

  // ───────────────────────── 서버 이벤트 → 클라이언트 ─────────────────────────

  /** 방 참여자(또는 일부)에게 최신 목록 행 + 안 읽은 총합 */
  private async pushRoomUpdate(roomId: number, only?: number[]) {
    // 메시지·읽음은 이미 저장됐다. 목록 갱신 알림이 실패해도 요청 자체를 실패로 돌리지 않는다.
    try {
      const memberIds = only ?? (await this.chatService.roomMemberIds(roomId));
      await Promise.all(
        memberIds.map(async (id) => {
          const [room, unreadTotal] = await Promise.all([
            this.chatService.roomSummary(roomId, id),
            this.chatService.unreadTotal(id),
          ]);
          this.server
            .to(userRoom(id))
            .emit('chat:updated', { room, unreadTotal });
        }),
      );
    } catch (e) {
      this.logger.warn(`chat:updated 전달 실패: ${describeError(e)}`);
    }
  }

  /**
   * 예약·거래 이벤트 (DB 커밋 이후 발행됨)
   * 전달에 실패해도 거래는 이미 완료된 상태 그대로 둔다. 클라이언트는 재연결 시 REST 로 다시 맞춘다.
   */
  private async onBookingEvent(name: TradeEventName, p: TradeEventPayload) {
    if (!p.bookingId) return;
    try {
      const roomId = await this.chatService.roomIdOfBooking(p.bookingId);
      this.server
        .to(p.memberIds.map(userRoom))
        .emit('trade:updated', {
          bookingId: p.bookingId,
          roomId,
          event: name,
          eventId: p.eventId ?? null,
          version: p.version ?? null,
          status: p.status ?? null,
          occurredAt: p.occurredAt ?? null,
        });
      if (!roomId) return;
      // 방금 트랜잭션에서 만든 시스템 메시지 (최근 몇 개를 보내고, 클라이언트가 id 로 중복 제거)
      const messages = await this.chatService.recentSystemMessages(roomId);
      for (const m of messages) {
        const event: MessageNewEvent = this.chatService.toMessage(m, -1);
        this.server.to(chatRoom(roomId)).emit('message:new', event);
      }
      await this.pushRoomUpdate(roomId);
    } catch (e) {
      this.logger.warn(
        `${name} 실시간 전달 실패 (거래는 그대로 유지): ${describeError(e)}`,
      );
    }
  }

  private onWalletEvent(p: TradeEventPayload) {
    // 잔액 숫자는 보내지 않는다 — 받은 쪽이 GET /wallet/me 로 서버 값을 다시 읽는다 (개인 방 user:{id} 에만)
    this.server.to(p.memberIds.map(userRoom)).emit('wallet:updated', {
      reason: 'trade',
      bookingId: p.bookingId ?? null,
      eventId: p.eventId ?? null,
      version: p.version ?? null,
      status: p.status ?? null,
      occurredAt: p.occurredAt ?? null,
    });
  }
}

const NOT_JOINED = '채팅방에 먼저 입장해 주세요.';
