import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/**
 * Swagger 설정 (학원 swgger.config.ts 재사용)
 * http://localhost:4000/api-docs
 *
 * 테스트 방법
 * 1) POST /api/auth/login 실행 → 브라우저에 HttpOnly 쿠키가 저장되어 이후 요청에 자동 포함
 * 2) 또는 Authorize 버튼에 accessToken 값을 Bearer 로 입력
 */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('TIMEMATE API')
    .setDescription('TIMEMATE 회원가입 · 로그인 · JWT 인증 API (STEP 5)')
    .setVersion('0.5.0')
    .addBearerAuth()
    .addCookieAuth('accessToken', { type: 'apiKey', in: 'cookie', name: 'accessToken' }, 'accessToken')
    .addCookieAuth('refreshToken', { type: 'apiKey', in: 'cookie', name: 'refreshToken' }, 'refreshToken')
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api-docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      withCredentials: true,
    },
  });
}
