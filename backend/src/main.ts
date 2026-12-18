import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { setupSwagger } from './config/swagger/swagger.config.js';
import { originCheck } from './common/middleware/origin-check.middleware.js';
import { ChatIoAdapter } from './common/adapter/chat-io.adapter.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const port = Number(process.env.PORT ?? 4000);
  const webOrigins = (process.env.WEB_ORIGIN ?? 'http://localhost:3100').split(',').map((o) => o.trim());

  app.setGlobalPrefix('api');

  // 쿠키 파싱 (req.cookies) — HttpOnly 토큰 쿠키를 읽기 위해 필요
  app.use(cookieParser());

  // CORS: 프론트 주소만 허용, 쿠키 포함(credentials)
  app.enableCors({
    origin: webOrigins,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    credentials: true,
  });

  // Socket.IO (STEP 7 채팅): 같은 포트의 /socket.io 경로, 프론트 Origin 만 허용
  app.useWebSocketAdapter(new ChatIoAdapter(app, webOrigins));

  // CSRF 대응: 상태 변경 요청의 Origin 검증 (Swagger UI 는 자기 자신 출처)
  app.use(originCheck([...webOrigins, `http://localhost:${port}`]));

  // DTO 검증: whitelist(정의되지 않은 필드 제거) + forbidNonWhitelisted(있으면 400) + transform(타입 변환)
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  // 업로드 이미지 정적 제공: /uploads/talents/{uuid}.webp (API prefix 밖)
  // nosniff: 브라우저가 내용을 다른 형식(HTML 등)으로 추측해 실행하지 않도록
  app.useStaticAssets(resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads'), {
    prefix: '/uploads/',
    index: false,
    dotfiles: 'deny',
    maxAge: '7d',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  });

  setupSwagger(app);
  app.enableShutdownHooks();

  await app.listen(port);
}
await bootstrap();
