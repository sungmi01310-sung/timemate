# TIMEMATE 실시간 채팅 — Socket.IO 이벤트 명세 (STEP 7)

> **STEP 14 갱신**: 다중 서버(Redis adapter)·오류 코드 추가(`MESSAGE_TOO_LONG`·`MESSAGE_CONFLICT`·`DATABASE_ERROR`, ACK `retryable`)·접속 상태 Redis 이전·연결 상태 7종.
> 최신 요약은 [SOCKET_EVENT_SPEC.md](SOCKET_EVENT_SPEC.md), 구조는 [SOCKET_ARCHITECTURE.md](SOCKET_ARCHITECTURE.md). 이 문서는 이벤트별 상세로 유지한다.

예약 1건 = 채팅방 1개. 거래 당사자(신청자·제공자) 두 사람만 참여한다.
초기 조회·이전 메시지·재연결 복구는 REST(`/api/chat/*`), 실시간 전송은 Socket.IO 로 한다.

- 서버: NestJS `ChatGateway` (`backend/src/gateway/chat/chat.gateway.ts`), 옵션은 `common/adapter/chat-io.adapter.ts`
- 클라이언트: `frontend/src/lib/socket.ts`(싱글톤) · `store/chatStore.ts`(이벤트 처리)
- 타입: 서버 `backend/src/type/chat.type.ts` ↔ 프론트 `frontend/src/lib/chat/types.ts` (같은 모양 유지)

## 1. 연결

| 항목 | 값 |
|---|---|
| 주소 | API 서버와 같은 출처 `http://localhost:4000`, 경로 `/socket.io` (운영: `wss://api.도메인/socket.io`) |
| 인증 | handshake 의 **HttpOnly 쿠키 `accessToken`** 만 사용 (`withCredentials: true`). URL Query String·`auth` 로 토큰을 받지 않는다 |
| 검사 순서 | Origin(`WEB_ORIGIN`) → JWT 서명·만료·issuer → Redis 블랙리스트(로그아웃) → 회원 상태 ACTIVE |
| 실패 | 연결 거절. 클라이언트 `connect_error` 의 `err.data.code` = `UNAUTHENTICATED` / `AUTH_EXPIRED` |
| 서버 room | `user:{memberId}` (연결 시 자동 입장), `chat:{roomId}` (`chat:join` 성공 시) |
| 메시지 크기 | `maxHttpBufferSize` 16KB — 이미지 등 바이너리를 소켓으로 받지 않는다 |

클라이언트는 `autoConnect: false` 로 만들고 로그인 확인 후 `connect()`, 로그아웃·세션 만료 시 `disconnect()` 한다.

### 토큰 만료·로그아웃

- 이벤트마다 서버가 `exp` 를 확인한다. 만료면 ack `AUTH_EXPIRED` + `chat:error` 후 연결을 끊는다.
  → 클라이언트는 `POST /api/auth/refresh`(쿠키 재발급) 1회 후 재연결. 실패하면 로그아웃 상태로 정리.
- 로그아웃하면 **그 토큰(jti)으로 연결된 소켓만** 끊는다 (`SessionEvents` → `ChatGateway.disconnectToken`). 다른 기기·브라우저 세션은 유지.
- **STEP 10 — 회원 단위 무효화** (`SessionEvents.emitRevokeAll` → `ChatGateway.disconnectMember`): 비밀번호 변경·다른 기기 로그아웃·회원 탈퇴 시
  Redis `revoked-before:{memberId}`(epoch ms, TTL = Access 수명)를 기록하고 그 회원의 소켓을 모두 끊는다.
  - 비밀번호 변경·다른 기기 로그아웃 → `AUTH_EXPIRED`. 요청한 기기는 Refresh 세션이 그대로라 refresh 1회 후 재연결되고, 다른 기기는 Refresh 세션이 지워져 로그아웃된다.
    (요청한 기기의 Refresh 를 교체하지 않는 이유: 끊긴 소켓의 refresh 가 HTTP 응답보다 먼저 도착하면 재사용 감지로 이 기기까지 로그아웃되기 때문)
  - 회원 탈퇴 → `UNAUTHENTICATED` (재연결하지 않음)
  - 이후 소켓 연결·이벤트에서 Access Token 의 발급 시각(`iatMs`, 없으면 `iat`×1000)이 기준보다 이르면 `AUTH_EXPIRED`

## 2. ack 형식

ack 를 받는 이벤트는 항상 아래 형태로 응답한다. 예외를 그대로 던지지 않는다.

```ts
type ChatAck<T> = { ok: true; data: T } | { ok: false; code: ChatErrorCode; message: string; retryable: boolean }; // retryable: STEP 14
```

| code | 의미 | 클라이언트 처리 |
|---|---|---|
| `UNAUTHENTICATED` | 쿠키 없음·위조·로그아웃된 토큰·정지 회원 | 로그인 상태 다시 확인 |
| `AUTH_EXPIRED` | Access Token 만료 | refresh 1회 → 재연결 |
| `NOT_FOUND` | 방이 없거나 참여자가 아님 (구분하지 않음) | "채팅방을 찾을 수 없어요" |
| `VALIDATION` | 입력값 오류 (빈 메시지, 형식) | 메시지 표시 |
| `MESSAGE_TOO_LONG` | 1000자 초과 (STEP 14) | 재전송 버튼 없음 |
| `MESSAGE_CONFLICT` | 같은 clientMessageId 로 다른 내용·방 (STEP 14) | 재전송 버튼 없음 |
| `DATABASE_ERROR` | DB 저장 실패 — 저장 안 됨 (STEP 14) | 전송 실패 + 재전송 버튼 |
| `RATE_LIMITED` | 10초에 10건 초과 / 연결당 10초 60이벤트 / 동시 연결 10개 초과(STEP 14) | 전송 실패 + 재전송 버튼 |
| `ROOM_CLOSED` | 거절·취소된 거래 (읽기 전용) | 입력창 비활성 |
| `INTERNAL` | 서버 오류 (DB 저장 실패 등) | 전송 실패 + 재전송 버튼 |

프론트에서만 쓰는 코드: `TIMEOUT`(ack 10초 초과), `OFFLINE`(연결 없음).

## 3. 클라이언트 → 서버

| 이벤트 | payload | ack data | 설명 |
|---|---|---|---|
| `chat:join` | `{ roomId }` | `ChatJoinedEvent` | 참여자 확인 후 `chat:{roomId}` 입장. 같은 내용으로 `chat:joined` 도 보낸다 |
| `chat:leave` | `{ roomId }` | `{ roomId }` | 방 나가기 (입력 중 표시 해제) |
| `message:send` | `{ roomId, content, clientMessageId, attachmentId? }` | `{ message, duplicate }` | **DB 저장 성공 후** 다른 소켓에 `message:new`. 같은 `clientMessageId` 재전송은 저장하지 않고 기존 메시지 반환(`duplicate: true`) |
| `message:read` | `{ roomId, lastReadMessageId }` | `{ lastReadMessageId, unreadTotal }` | 읽은 위치를 **앞으로만** 이동 (MySQL 저장). 이동했을 때만 `message:read` 전파 |
| `typing:start` | `{ roomId }` | 없음 | 입장한 방만. 서버 1초 간격 제한, DB 저장 안 함 |
| `typing:stop` | `{ roomId }` | 없음 | |

- 보낸 사람 id 는 **payload 에서 받지 않는다** (`socket.data.memberId` = 연결 시 JWT 에서 서버가 넣은 값). payload 에 `senderId`·`type: "SYSTEM"` 을 넣어도 무시된다.
- `content`: 앞뒤 공백 제거 후 1~1000자. `clientMessageId`: `[A-Za-z0-9_-]{8,64}` (프론트는 `crypto.randomUUID()`).
- `attachmentId` (STEP 16): 이미지 메시지. **파일 내용(Base64·바이너리)은 소켓으로 보내지 않는다** — 먼저 `POST /api/uploads/presigned-url`(purpose=CHAT, chatRoomId) → 저장소 직접 업로드 → `POST /api/uploads/{id}/complete` 로 검증된(VERIFIED) 파일 ID 만 보낸다. 서버는 저장 트랜잭션 안에서 "내가 올린 · 이 방 · 검증 완료 · 아직 안 쓴" 파일인지 확인하고 연결한다(실패 시 `ATTACHMENT_INVALID`, 재시도 불가). 이미지가 있으면 `content` 는 비어 있어도 된다. 메시지의 `attachment: { id, width, height }` 로 받고, 보여 줄 때 `GET /api/uploads/{id}` 로 5분짜리 주소를 받는다(참여자만).

## 4. 서버 → 클라이언트

| 이벤트 | 대상 room | payload | 언제 |
|---|---|---|---|
| `chat:joined` | 입장한 소켓 | `{ roomId, lastMessageId, counterpartOnline, counterpartLastReadMessageId }` | `chat:join` 성공 |
| `message:new` | `chat:{roomId}` (보낸 소켓 제외) | `ChatMessage` | 메시지 저장 후 / 거래 시스템 메시지 커밋 후 |
| `chat:updated` | `user:{memberId}` | `{ room: ChatRoomSummary, unreadTotal }` | 새 메시지·읽음·거래 변경 → 목록 행·헤더 배지 갱신 |
| `message:read` | `chat:{roomId}` | `{ roomId, memberId, lastReadMessageId }` | 읽음 위치가 앞으로 이동했을 때 |
| `typing:updated` | `chat:{roomId}` (본인 제외) | `{ roomId, memberId, typing }` | 입력 시작·중지. 받은 쪽은 5초 뒤 자동 해제 |
| `presence:updated` | 함께 방이 있는 상대의 `user:{id}` | `{ memberId, online, lastSeenAt? }` | 첫 소켓 연결(0→1) / 마지막 소켓 종료(1→0) — 탭 여러 개 고려 |
| `trade:updated` | 거래 당사자 `user:{id}` | `{ bookingId, roomId, event, eventId, version, status, occurredAt }` | 예약·거래 상태 변경 **커밋 후** → 거래 패널이 `GET /api/bookings/:id` 로 다시 조회 |
| `wallet:updated` | 해당 회원 `user:{id}` | `{ reason, bookingId, eventId, version, status, occurredAt }` | 코인 잠금·반환·정산 커밋 후 → `GET /api/wallet/me` 다시 조회 |
| `chat:error` | 해당 소켓 | `{ code, message }` | 토큰 만료·로그아웃으로 끊기 직전 |

> STEP 15: 거래·지갑 이벤트는 Transactional Outbox 워커가 커밋 후 발행한다(최소 1회 전달). `eventId` 로 중복을, `version`(상태 이력 id, 예약별 증가)으로 순서 역전을 걸러낸다 — 프론트 `lib/realtime/payment-events.ts`. 자세한 내용은 `PAYMENT_ARCHITECTURE.md`.

`trade:updated.event`: `booking.requested` · `booking.accepted` · `booking.rejected` · `trade.confirmed` · `trade.completionRequested` · `trade.completed` · `trade.cancelled` · `trade.disputed`

### 마이페이지 실시간 갱신 (STEP 10)

새 이벤트는 없다. 기존 이벤트를 `useMyRealtime`(lib/my/realtime.ts)이 구독해 **화면을 비우지 않고 REST 로 다시 조회**한다 (400ms 디바운스, 재연결(`connect`) 시에도 1회 재조회 → 끊긴 동안 놓친 변경 복구).

| 화면 | 구독 이벤트 | 다시 조회하는 API |
|---|---|---|
| 대시보드 `/my` | `trade:updated` · `wallet:updated` · `group:updated` · `challenge:updated` | `/members/me/dashboard`, `/members/me/activity-summary` |
| 캘린더 `/my/calendar` | 위와 같음 | `/calendar/me` |
| 거래 관리 `/my/trades` | `trade:updated` | `/bookings/all` |
| Time Coin `/my/coin` | `wallet:updated` · `trade:updated` | `/wallet/me/summary`, `/statistics`, `/history` |

재조회가 실패하면 이전 데이터를 유지하고 "최신 정보(목록·일정)를 불러오지 못했어요" 안내만 띄운다 (실패를 성공처럼 보이지 않게).

## 5. 시스템 메시지 (거래 알림)

- 예약 상태 이력(`tbl_booking_status_history`)을 쓰는 **같은 트랜잭션**에서 `writeSystemMessage()` 로 만든다
  (`BookingRepository.create / addHistory / changeStatus` — STEP 6 신청·수락·거절, STEP 8 확정·완료·취소·신고).
- `systemEventId = "history:{이력 id}"` UNIQUE → 같은 이력으로 두 번 만들어지지 않는다. 이력이 롤백되면 메시지도 롤백.
- 회원이 시스템 메시지를 만들 수 있는 입력 경로(소켓·REST)는 없다.
- 실시간 전달은 커밋 후 `TradeEvents` → `ChatGateway` 가 최근 시스템 메시지를 `message:new` 로 보낸다 (클라이언트는 id 로 중복 제거).
  전달이 실패해도 거래는 이미 완료된 상태 그대로이며, 재연결 시 REST 로 맞춘다. **재정산·취소하지 않는다.**
- 예약 상태는 채팅 테이블에 복사하지 않는다. 목록·패널은 매번 `tbl_booking` 원본을 읽는다.

## 6. 누락·중복 방지

| 상황 | 방법 |
|---|---|
| 방 입장 | `chat:join`(ack) → REST 최신 30개 → **id 로 합치기**. 입장 후 도착한 실시간 메시지와 REST 결과가 겹쳐도 한 번만 표시 |
| 재연결 | 소켓 `connect` → 열린 방 다시 `chat:join` → `GET messages?after={마지막 id}` 반복(최대 5페이지, 넘으면 최신부터 다시) → 목록·안 읽은 수·지갑·거래 패널 다시 조회 |
| 재전송 | 같은 `clientMessageId` 로 다시 보냄 → 서버 UNIQUE(`senderId, clientMessageId`) 로 1건만 저장 |
| 이전 메시지 | `GET messages?before={가장 오래된 id}` (커서). 스크롤 위치 유지 |

## 7. REST API (`/api/chat`, 로그인 필요)

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/chat/rooms?filter=all\|unread\|active&q=` | 내 채팅방 (최근 메시지순) |
| GET | `/chat/rooms/:roomId` | 방 상세 (상대 읽음 위치 포함). 참여자가 아니면 404 |
| GET | `/chat/rooms/:roomId/messages?before=&after=&limit=` | 커서 조회 (id 오름차순, 최대 50) |
| GET | `/chat/rooms/by-booking/:bookingId` | 예약의 채팅방 ("채팅하기" 버튼) |
| GET | `/chat/unread-count` | 안 읽은 메시지 총합 (헤더 배지) |
| POST | `/chat/rooms/:roomId/read` | 읽음 처리 (앞으로만) |

채팅방 생성 API 는 없다 (예약 신청 트랜잭션에서 서버가 만든다). 메시지 전송도 소켓 한 경로로만 한다.
기존 예약의 채팅방은 `cd backend && npm run build && npm run chat:backfill` (멱등).

## 8. 배포 — CORS · WSS · Nginx

- CORS·Origin: `WEB_ORIGIN`(쉼표 구분)만 허용. WebSocket 업그레이드에는 브라우저 CORS 가 적용되지 않으므로
  `allowRequest` 에서 Origin 을 직접 검사한다 (쿠키 인증 소켓을 다른 사이트가 여는 것 방지).
- HTTPS 사이트에서는 `wss://` 만 쓸 수 있다. TLS 는 Nginx 에서 끝내고 Node 는 http 로 둔다.
- 쿠키: 운영에서는 `Secure`, 프론트·API 도메인이 다르면 `SameSite` 설정을 STEP 5 쿠키 정책과 함께 맞춘다.
- 프론트 `NEXT_PUBLIC_SOCKET_URL` (없으면 `NEXT_PUBLIC_API_URL` 의 출처 사용).

```nginx
# /etc/nginx/conf.d/timemate-api.conf  (예시 — 아직 배포하지 않음)
map $http_upgrade $connection_upgrade {
  default upgrade;
  ''      close;
}

server {
  listen 443 ssl http2;
  server_name api.example.com;
  # ssl_certificate / ssl_certificate_key ...

  location /socket.io/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 75s;   # pingInterval(25s) + pingTimeout(20s) 보다 길게
    proxy_buffering off;
  }

  location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

### 서버 여러 대 (STEP 14 구현)

- `@socket.io/redis-adapter` 로 room emit 을 서버 간에 공유한다 (`SOCKET_REDIS_ADAPTER`, `SOCKET_ADAPTER_KEY`).
- 접속 상태는 `PresenceService`(Redis ZSET + TTL, 장애 시 메모리 대체)로 옮겼다. `PresenceRegistry`(메모리)는 삭제.
- 로드밸런서: polling 을 쓰면 sticky session 필요, 또는 `transports: ["websocket"]` 고정 — [SOCKET_ARCHITECTURE.md](SOCKET_ARCHITECTURE.md) §5. 실제 구성은 미검증.

## 9. 보안 점검 목록

| 항목 | 처리 |
|---|---|
| 비로그인 연결 | 연결 거절 (`UNAUTHENTICATED`) |
| 토큰 노출 | HttpOnly 쿠키만. JS 로 읽지 않음, URL Query 에 넣지 않음 |
| 다른 사이트에서 소켓 열기 | Origin 검사 (`allowRequest`) |
| 보낸 사람 위조 | payload 의 회원 id 무시, `socket.data.memberId` 만 사용 |
| 남의 방 접근 | 이벤트·REST 마다 참여자 확인, 아니면 404 (존재 여부 비공개) |
| 연결만 되면 모든 이벤트 허용? | 아니오 — 이벤트마다 만료·참여자 검사, typing 은 입장한 방만 |
| 시스템 메시지 위조 | 생성 경로가 서버 트랜잭션뿐. `type` 입력 무시 |
| 저장 실패 메시지 전달 | DB 저장 성공 후에만 emit. 실패는 ack 실패로 보낸 사람에게만 |
| XSS | React 텍스트 렌더링만 (`dangerouslySetInnerHTML` 없음). 저장은 원문 그대로 |
| 도배 | 회원당 10초 10건(Redis), 길이 1000자, 소켓 버퍼 16KB, typing 서버 1초 제한 |
| 로그아웃 후 소켓 | 해당 jti 소켓 즉시 종료, 재연결 거절 |
| 다른 사람의 clientMessageId | 응답에서 숨김 |
| 거래 로직 | Gateway 에 코인 차감·LOCK·정산·반환 없음. 기존 REST(TradeService 트랜잭션)만 사용 |

## 10. 미지원 (이번 단계)

- **이미지 첨부**: 파일 저장소(S3 등)를 도입하지 않아 제공하지 않는다. 첨부 버튼 없음.
- 예약 전 문의 채팅: 채팅은 예약에 연결된 방만 있다.
- 메시지 수정·삭제, 신고, 차단. (STEP 11: 서비스 내부 알림 센터·실시간 알림은 구현, 브라우저 푸시·이메일·SMS 는 미연동)

---

# 커뮤니티 실시간 이벤트 (STEP 9)

채팅과 **같은 Socket.IO 연결**(같은 서버·쿠키 인증·Origin 검사)을 그대로 쓴다. 새 연결이나 라이브러리는 없다.

- 소켓은 로그인 회원만 연결된다 → **비회원은 실시간 없이 REST 로만** 본다 (열람은 가능).
- 서버 → 클라이언트 이벤트는 모두 **REST 요청이 MySQL 에 저장된 뒤에만** 보낸다 (`CommunityEvents` → `CommunityGateway`).
  실패한 요청(400·403·409·429 등)은 이벤트를 만들지 않는다.
- 전체 broadcast 없음: 게시글은 `post:{postId}` 방, 모임·챌린지는 관련 회원의 `user:{memberId}` 방에만 보낸다.
- 소켓으로 글·댓글을 **저장하지 않는다**. 클라이언트가 `comment:created` 등을 보내도 서버는 무시한다.

## 클라이언트 → 서버 (ack: `{ ok: true, data } | { ok: false, code, message }`)

| 이벤트 | payload | 설명 |
|---|---|---|
| `community:join` | `{ postId }` | 게시글 상세 진입 시. 없는 글·삭제된 글은 `NOT_FOUND`. 한 연결은 게시글 방 1개만 (다른 글로 이동하면 이전 방에서 나감) |
| `community:leave` | `{ postId }` | 상세 화면을 떠날 때 |

재연결되면 서버 쪽 방 정보가 비므로 클라이언트가 `community:join` 을 다시 보내고, 끊긴 동안 놓친 변경은 REST(글 상세·댓글 1페이지)로 다시 맞춘다.

## 서버 → 클라이언트

| 이벤트 | 받는 곳 | payload | 화면 동작 |
|---|---|---|---|
| `comment:created` | `post:{id}` | `{ postId, comment, commentCount }` | 댓글 목록에 id 기준 병합(중복 없음). `comment` 은 보는 사람과 무관한 값(`liked=false`, `isAuthor=false`) — 내 글인지는 받는 쪽이 내 id 로 판단 |
| `comment:updated` | `post:{id}` | `{ postId, comment }` | 내용·수정됨 갱신 (내 좋아요 상태는 유지) |
| `comment:deleted` | `post:{id}` | `{ postId, commentId, parentId, commentCount }` | 목록에서 제거 / 답글이 있으면 "삭제된 댓글입니다" |
| `post:updated` | `post:{id}` | `{ postId, kind: 'edited' \| 'deleted' \| 'counts', likeCount? }` | edited → 화면을 비우지 않고 다시 조회, deleted → 삭제 안내, counts → 좋아요 수 |
| `group:updated` | 관련 회원 `user:{id}` | `{ groupId }` | 모임 상세를 REST 로 다시 조회 (신청 메시지 등 내용은 이벤트에 넣지 않음) |
| `challenge:updated` | 본인 `user:{id}` | `{ challengeId }` | 다른 탭·기기에서 참여·인증 → 진행률·피드 다시 조회 (진행률은 항상 서버 값) |

- `group:updated` 대상: 신청·취소·나가기 → 모임장+본인 / 수락·거절 → 모임장+대상 / 마감·종료·수정 → 모임장+승인·대기 회원
- 댓글 수: 내 작성·삭제는 REST 응답(+1/-1)과 소켓(서버 절대값) 두 경로로 오므로, 같은 댓글 id 는 한 번만 반영한다.

## 보안 점검 (커뮤니티)

| 항목 | 처리 |
|---|---|
| 작성자 위조 | 작성자·신고자는 JWT 회원. body 의 `authorId`·`reporterId` 등은 ValidationPipe(forbidNonWhitelisted)로 400 |
| 저장 실패 내용 전달 | 서비스가 저장에 성공한 뒤에만 emit |
| 개인정보 | 이벤트에 이메일·거래 id·신청 메시지 없음. 모임·챌린지 이벤트는 id 만 |
| 방 남용 | 연결당 게시글 방 1개, 볼 수 있는 글만 입장 |
| Time Coin | 커뮤니티 활동은 코인을 지급·차감하지 않는다 (WalletModule·TradeService 미사용) |

---

# 알림 실시간 이벤트 (STEP 11)

새 연결을 만들지 않는다. 채팅과 같은 소켓 연결·쿠키 인증을 쓰고, ChatGateway 가 연결 때 넣어 준 **`user:{memberId}` 방**으로만 보낸다.
방 이름은 서버가 토큰에서 꺼낸 memberId 로만 만들어지므로 다른 회원의 알림을 받을 수 없다. 클라이언트 → 서버 알림 이벤트는 없다 (보내도 무시).

알림의 원본은 MySQL `tbl_notification`. **DB 저장(또는 읽음·삭제)이 끝난 뒤에만** 아래 이벤트를 보낸다.

| 이벤트 | payload | 언제 |
|---|---|---|
| `notification:new` | `{ notification: NotificationResponse, unreadCount }` | 새 알림 저장 후 |
| `notification:read` | `{ id, unreadCount }` | 한 건 읽음 (다른 탭·기기 동기화) |
| `notification:read-all` | `{ unreadCount }` | 모두 읽음 |
| `notification:deleted` | `{ id, unreadCount }` | 삭제(숨김) |
| `notification:unread-count` | `{ unreadCount }` | 위 4가지 뒤에 항상 함께 → 헤더 배지 |

## 누락 복구

- 전달이 실패해도 알림은 DB 에 있다. 클라이언트(`NotificationConnection`)는 소켓 `connect`(재연결 포함) 때마다 `GET /api/notifications/unread-count` 로 배지를 다시 맞추고, 알림 센터는 `GET /api/notifications` 로 다시 조회한다.
- 서버 쪽: 거래 이벤트 처리 중 서버가 멈췄을 때를 대비해 스케줄러가 5분마다 최근 24시간의 거래 상태 이력을 다시 훑는다 (`history:{id}` 키로 중복 없이).

## 알림이 만들어지는 곳 (이벤트 → 알림)

| 출처 | 받는 사람 | 중복 방지 키 (`recipientId` + `eventKey` UNIQUE) |
|---|---|---|
| 거래 이벤트(TradeEvents, 커밋 후) → 상태 이력 1행 | 행동한 사람을 뺀 거래 당사자 | `history:{이력 id}` (반환은 `history:{id}:refund`) |
| 채팅 메시지 저장 후 (ChatGateway) | 그 방을 **보고 있지 않은** 상대 | `chat:{roomId}:after:{상대가 마지막으로 읽은 메시지 id}` → 연속 메시지는 1건 |
| 댓글·답글 (`comment.created`) | 글쓴이 · 원댓글 작성자 (본인 제외) | `comment:{commentId}` |
| 좋아요 (`notify.postLiked`) | 글쓴이 (본인 제외) | `like:{postId}:{likerId}` |
| 모임 신청·승인·거절·마감·종료 (`notify.group`) | 모임장 / 신청자 / 참여자 | `group-member:{참여행 id}:{상태}:{변경 시각}`, `group:{id}:close` |
| 챌린지 인증 (`challenge.updated`) | 목표를 채운 **본인** (자기 알림 예외) | `challenge:{id}:goal` |
| 스케줄러 | 확정 예약 당사자 / 챌린지 참여자 | `reminder:{bookingId}:24h|1h:{시작시각}`, `challenge:{id}:start|end|remind:{날짜}` |
| 비밀번호 변경 · 다른 기기 로그아웃 | 본인 (계정 보안 — 끌 수 없음) | `security:{종류}:{시각}` |

알림 생성 실패는 로그만 남기고 호출한 쪽에 예외를 던지지 않는다 → 이미 완료된 거래·메시지가 되돌려지지 않는다.
