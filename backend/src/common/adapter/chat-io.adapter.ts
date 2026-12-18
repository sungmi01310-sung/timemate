import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';

/**
 * Socket.IO 서버 옵션 (CORS · Origin 검사)
 *
 * - CORS 는 브라우저 polling 요청에만 적용되고, WebSocket 업그레이드에는 적용되지 않는다.
 *   쿠키로 인증하므로 다른 사이트가 소켓을 여는 것(CSWSH)을 막기 위해 allowRequest 에서 Origin 을 직접 확인한다.
 * - 운영(HTTPS)에서는 Nginx 가 TLS 를 끝내고 wss:// 로 들어온다 (docs/socket-events.md).
 */
export class ChatIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly allowedOrigins: string[],
  ) {
    super(app);
  }

  createIOServer(port: number, options?: Partial<ServerOptions>) {
    const merged: Partial<ServerOptions> = {
      ...options,
      path: '/socket.io',
      cors: { origin: this.allowedOrigins, credentials: true },
      allowRequest: (req, callback) => {
        const origin = req.headers.origin;
        callback(null, typeof origin === 'string' && this.allowedOrigins.includes(origin));
      },
      maxHttpBufferSize: 16 * 1024, // 메시지 1000자면 충분 — 큰 데이터(이미지 등)를 소켓으로 받지 않는다
      pingInterval: 25_000,
      pingTimeout: 20_000,
    };
    return super.createIOServer(port, merged as ServerOptions);
  }
}
