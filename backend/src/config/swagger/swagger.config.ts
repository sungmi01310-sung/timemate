import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/**
 * Swagger 설정 (학원 swgger.config.ts 재사용) — STEP 12에서 설명·버전을 현재 API 기준으로 갱신
 * http://localhost:4000/api-docs
 *
 * 테스트 방법
 * 1) POST /api/auth/login 실행 → 브라우저에 HttpOnly 쿠키가 저장되어 이후 요청에 자동 포함
 * 2) 또는 Authorize 버튼에 accessToken 값을 Bearer 로 입력
 */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('TIMEMATE API')
    .setDescription(
      [
        '시간으로 재능을 교환하는 TIMEMATE REST API (1시간 = 1 Time Coin).',
        '',
        '- 그룹: 인증 · 회원 · 재능 · 신청·예약(거래·Time Coin 정산) · 지갑 · 채팅 · 커뮤니티(글·댓글·좋아요·모임·챌린지·신고) · 캘린더 · 알림 · 통계 · Health',
        '- 응답 형식: 성공 { success, message, data } / 실패 { statusCode, message, error } — 5xx 는 내부 정보 없이 일반 안내만 준다',
        '- 인증: 로그인하면 accessToken·refreshToken 이 HttpOnly 쿠키로 저장되고 이후 요청에 자동 포함된다. 헤더 Authorization: Bearer 도 받는다',
        '- 코인 금액·회원 id 는 서버가 정한다. 요청 본문에 없는 필드를 보내면 400 (whitelist)',
        '- 실시간 이벤트(채팅·거래·지갑·알림)는 Socket.IO — docs/socket-events.md 참고',
      ].join('\n'),
    )
    .setVersion('0.12.0')
    .addBearerAuth()
    .addCookieAuth(
      'accessToken',
      { type: 'apiKey', in: 'cookie', name: 'accessToken' },
      'accessToken',
    )
    .addCookieAuth(
      'refreshToken',
      { type: 'apiKey', in: 'cookie', name: 'refreshToken' },
      'refreshToken',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api-docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      withCredentials: true,
    },
  });
}
