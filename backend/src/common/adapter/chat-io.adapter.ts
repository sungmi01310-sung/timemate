import { Logger, type INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { RedisClientType } from 'redis';
import type { Server, ServerOptions } from 'socket.io';
import {
  ADAPTER_REQUEST_TIMEOUT_MS,
  CHAT_MESSAGE_MAX,
} from '../../config/chat.constants.js';

export interface AdapterStatus {
  enabled: boolean;
  pub: boolean;
  sub: boolean;
}

/**
 * Socket.IO 서버 옵션 (CORS · Origin 검사) + Redis adapter (STEP 14)
 *
 * - CORS 는 브라우저 polling 요청에만 적용되고, WebSocket 업그레이드에는 적용되지 않는다.
 *   쿠키로 인증하므로 다른 사이트가 소켓을 여는 것(CSWSH)을 막기 위해 allowRequest 에서 Origin 을 직접 확인한다.
 * - 운영(HTTPS)에서는 Nginx 가 TLS 를 끝내고 wss:// 로 들어온다 (docs/SOCKET_ARCHITECTURE.md).
 *
 * Redis adapter
 * - 서버 A 에서 `server.to('user:7').emit()` 하면 Redis Pub/Sub 으로 서버 B 의 user:7 소켓에도 전달된다.
 * - publish 전용·subscribe 전용 연결을 기존 Redis 클라이언트에서 duplicate() 로 따로 만든다 (구독 중인 연결은 다른 명령을 못 씀).
 * - @socket.io/redis-adapter 8.3 은 publish 실패(Promise 거절)를 처리하지 않는다 → 그대로 두면 Redis 장애 때
 *   처리되지 않은 거절로 Node 프로세스가 종료될 수 있다. publish 를 감싸 실패를 기록만 하고 삼킨다.
 *   (이 서버에 붙은 소켓에는 adapter 가 로컬로 먼저 전달하므로 영향이 없다. 다른 서버 소켓만 그 순간 이벤트를 못 받는다 → 재연결·REST 재조회로 복구)
 * - 메시지는 Redis 에 저장되지 않는다 (Pub/Sub 은 전달만). 원본은 항상 MySQL.
 */
export class ChatIoAdapter extends IoAdapter {
  private readonly log = new Logger('SocketAdapter');
  private adapterFactory: ReturnType<typeof createAdapter> | null = null;
  private pub: RedisClientType | null = null;
  private sub: RedisClientType | null = null;

  constructor(
    app: INestApplicationContext,
    private readonly allowedOrigins: string[],
  ) {
    super(app);
  }

  /** Redis adapter 연결 — main.ts 에서 app.useWebSocketAdapter 전에 호출 */
  async connectToRedis(base: RedisClientType, onPublishError: () => void) {
    const pub = base.duplicate();
    const sub = base.duplicate();
    pub.on('error', (e: Error) =>
      this.log.warn(`Redis adapter(pub) 오류: ${e.message}`),
    );
    sub.on('error', (e: Error) =>
      this.log.warn(`Redis adapter(sub) 오류: ${e.message}`),
    );
    await Promise.all([pub.connect(), sub.connect()]);

    const rawPublish = pub.publish.bind(pub);
    (
      pub as unknown as {
        publish: (...a: Parameters<typeof rawPublish>) => Promise<number>;
      }
    ).publish = (...args) =>
      rawPublish(...args).catch((e: Error) => {
        onPublishError();
        this.log.warn(
          `서버 간 이벤트 전달 실패 (이 서버 소켓에는 전달됨): ${e.message}`,
        );
        return 0;
      });

    this.pub = pub as RedisClientType;
    this.sub = sub as RedisClientType;
    this.adapterFactory = createAdapter(pub, sub, {
      key: process.env.SOCKET_ADAPTER_KEY ?? 'timemate:socket.io',
      requestsTimeout: ADAPTER_REQUEST_TIMEOUT_MS,
    });
    this.log.log('Socket.IO Redis adapter 연결 완료');
  }

  status(): AdapterStatus {
    return {
      enabled: this.adapterFactory !== null,
      pub: this.pub?.isReady ?? false,
      sub: this.sub?.isReady ?? false,
    };
  }

  /** 앱 종료 시 Socket.IO 서버를 닫은 뒤 adapter 전용 Redis 연결도 닫는다 */
  async close(server: Server) {
    await super.close(server);
    await Promise.allSettled([this.pub?.quit(), this.sub?.quit()]);
  }

  createIOServer(port: number, options?: Partial<ServerOptions>) {
    const merged: Partial<ServerOptions> = {
      ...options,
      path: '/socket.io',
      cors: { origin: this.allowedOrigins, credentials: true },
      allowRequest: (req, callback) => {
        const origin = req.headers.origin;
        callback(
          null,
          typeof origin === 'string' && this.allowedOrigins.includes(origin),
        );
      },
      // 메시지 1000자(UTF-8 최대 3바이트) + 여유. 이미지 등 큰 데이터를 소켓으로 받지 않는다
      maxHttpBufferSize: Math.max(16 * 1024, CHAT_MESSAGE_MAX * 4 + 1024),
      pingInterval: 25_000,
      pingTimeout: 20_000,
      connectTimeout: 10_000,
    };
    const server = super.createIOServer(
      port,
      merged as ServerOptions,
    ) as Server;
    if (this.adapterFactory) server.adapter(this.adapterFactory);
    return server;
  }
}
