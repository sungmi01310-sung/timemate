# TIMEMATE 실시간 통신 구조 (STEP 14)

> 이벤트 이름·payload 는 [SOCKET_EVENT_SPEC.md](SOCKET_EVENT_SPEC.md), 저장·중복·복구 규칙은 [MESSAGE_RELIABILITY.md](MESSAGE_RELIABILITY.md),
> 측정 결과는 [SOCKET_TEST_REPORT.md](SOCKET_TEST_REPORT.md) · [SOCKET_PERFORMANCE_REPORT.md](SOCKET_PERFORMANCE_REPORT.md),
> 장애 대응은 [SOCKET_TROUBLESHOOTING.md](SOCKET_TROUBLESHOOTING.md).
> STEP 7 의 [socket-events.md](socket-events.md) 는 이벤트별 상세(커뮤니티·알림 포함)로 계속 유효하다.

## 1. 한눈에 보기

```
브라우저 (Next.js, 3100)                      NestJS 서버 A (4000)            NestJS 서버 B (…)
 socket.io-client ──(HttpOnly 쿠키, wss)──▶   ChatIoAdapter                   ChatIoAdapter
   chatStore (상태 7종·재전송·복구)            ├ allowRequest: Origin 검사      │
                                              ├ ChatGateway (얇은 전달 계층)   │
                                              │   └ ChatService ─▶ MySQL ◀─────┼── (원본 저장소, 트랜잭션)
                                              ├ NotificationGateway            │
                                              ├ CommunityGateway               │
                                              └ Redis adapter ◀── Pub/Sub ──▶ Redis adapter
                                                    PresenceService ─▶ Redis ◀─ PresenceService
                                                    (접속 상태·전송 제한·블랙리스트 — 메시지는 저장하지 않음)
```

| 구성 요소 | 파일 | 역할 |
|---|---|---|
| ChatIoAdapter | `backend/src/common/adapter/chat-io.adapter.ts` | Socket.IO 서버 옵션(Origin 검사, 16KB 버퍼, 10초 연결 제한), Redis adapter 연결·publish 실패 흡수 |
| ChatGateway | `backend/src/gateway/chat/chat.gateway.ts` | 연결 인증 미들웨어, Room 관리, 이벤트 → 서비스 호출 → ACK, 커밋 후 이벤트 전달 |
| ChatService | `backend/src/service/chat/chat.service.ts` | 참여자 확인, 메시지 저장(멱등), 읽음, 전송 제한 |
| ChatRepository | `backend/src/repository/chat/chat.repository.ts` | 방 행 잠금(`FOR UPDATE`) 후 INSERT |
| PresenceService | `backend/src/service/chat/presence.service.ts` | Redis 기반 다중 서버 접속 상태, 장애 시 서버 메모리 대체 |
| SocketMetrics | `backend/src/service/chat/socket-metrics.service.ts` | 카운터·ACK 지연 p50/p95 (`GET /api/health/realtime`) |
| SocketAuthService | `backend/src/service/chat/socket-auth.service.ts` | 쿠키 JWT 검증 (STEP 7·10·13 정책 그대로) |
| chatStore | `frontend/src/store/chatStore.ts` | 연결 상태, ACK 대기·재전송, 재연결 복구 |

## 2. 설계 원칙

1. **MySQL 이 원본**. 메시지·읽음·거래·코인·알림은 모두 MySQL 에 먼저 저장하고, 저장(커밋)이 끝난 뒤에만 소켓으로 알린다.
   Redis 는 Pub/Sub 전달·접속 상태·제한 카운터·블랙리스트에만 쓰고 메시지를 보관하지 않는다.
2. **Gateway 는 얇게**. 결제·코인 잠금·정산·반환은 기존 REST(`TradeService` 트랜잭션)에서만 일어나고, Gateway 는 `TradeEvents`(커밋 후 발행)를 받아 알리기만 한다.
3. **신원은 서버가 정한다**. 회원 id 는 handshake 쿠키의 JWT 에서 꺼낸 `socket.data.memberId` 만 쓴다. payload 의 `userId`·`senderId`·`type` 은 무시한다.
4. **전체 broadcast 없음**. 모든 서버 → 클라이언트 이벤트는 `user:{id}` / `chat:{roomId}` / `post:{id}` 방으로만 보낸다 (`io.emit` 사용처 없음).
5. **실시간은 보조 경로**. 소켓 전달은 유실될 수 있다고 가정하고, 클라이언트는 재연결마다 REST 커서로 DB 와 다시 맞춘다.

## 3. 연결 인증 흐름

```
클라이언트 io(url, { withCredentials: true })   ← 토큰을 URL·auth 에 넣지 않음
  └ HTTP 업그레이드 요청 (쿠키 accessToken 자동 첨부)
서버
  1. allowRequest: Origin ∈ WEB_ORIGIN ?            (아니면 거절 — CSWSH 방지)
  2. server.use 미들웨어
     - SocketAuthService.authenticate(cookie)
       서명·만료·issuer → Redis 블랙리스트(jti) → revoked-before(회원 단위) → 회원 ACTIVE
       (Redis 를 확인할 수 없으면 거절 = fail-closed)
     - 동시 연결 상한: PresenceService.liveCount(memberId) ≥ 10 → RATE_LIMITED
     - socket.data = { memberId, jti, exp, connId, seq, … }
  3. handleConnection: join(`user:{memberId}`), 접속 상태 등록(첫 연결이면 상대에게 online)
실패 → connect_error, err.data = { code, retryable }
```

- 연결 후에도 **이벤트마다** `exp` 를 확인한다. 만료면 `AUTH_EXPIRED` ACK + `chat:error` 후 연결을 끊고, 클라이언트는 `POST /api/auth/refresh` 1회 후 재연결한다(STEP 13 쿠키 정책 그대로).
- 로그아웃 → 그 토큰(jti) 소켓만, 비밀번호 변경·다른 기기 로그아웃·탈퇴 → 회원의 모든 소켓을 끊는다. 소켓 조회는 `fetchSockets()` 로 **모든 서버**에서 한다.

## 4. Room 설계

| Room | 입장 | 용도 |
|---|---|---|
| `user:{memberId}` | 연결 시 서버가 자동 | 개인 알림, `chat:updated`, `trade:updated`, `wallet:updated`, `presence:updated` |
| `chat:{roomId}` | `chat:join` 성공 시 (참여자 확인 후) | `message:new`, `message:read`, `typing:updated` |
| `post:{postId}` | `community:join` (STEP 9) | 댓글·게시글 변경 |

방 이름은 서버가 DB 확인을 거친 숫자 id 로만 만든다. 클라이언트가 방 이름 문자열을 넘겨 임의로 입장할 수 없다(`"chat:5"` 같은 값은 `VALIDATION`).

## 5. 다중 서버 (Redis adapter)

- `@socket.io/redis-adapter@8.3` + 기존 node-redis 클라이언트의 `duplicate()` 로 pub·sub 연결을 따로 만든다.
- 채널 접두어 `SOCKET_ADAPTER_KEY`(기본 `timemate:socket.io`). **Pub/Sub 은 Redis DB 번호와 무관**하므로 같은 Redis 를 쓰는 다른 환경(테스트 등)은 접두어를 반드시 다르게 한다.
- 서버 A 의 `server.to('user:7').emit()` → 자기 소켓에 바로 전달 + Redis publish → 서버 B 가 자기 `user:7` 소켓에 전달.
- `fetchSockets()`(로그아웃 시 다른 서버 소켓 끊기, "보고 있는 방" 판단)는 서버 간 요청이다. 실패·시간 초과(3초)면 이 서버 소켓만 처리한다(`crossServerFallbacks` 카운트). 다른 서버의 남은 소켓은 이벤트마다 하는 만료·블랙리스트 확인이 막는다.
- **publish 실패 흡수**: adapter 8.3 은 publish 거절을 처리하지 않아 Redis 장애 때 프로세스가 종료될 수 있다. publish 를 감싸 실패를 기록(`adapterPublishErrors`)하고 삼킨다.
- 끄기: `SOCKET_REDIS_ADAPTER=false` → 서버 1대용 메모리 adapter.

### Connection State Recovery 를 쓰지 않는 이유

Socket.IO 의 Connection State Recovery 는 공식 Redis adapter(Pub/Sub)에서 지원되지 않는다(Redis Streams adapter 필요 → 새 라이브러리).
TIMEMATE 는 이미 MySQL id 커서(`GET /chat/rooms/:id/messages?after=`)로 복구하므로 추가하지 않았다. 복구의 기준은 언제나 DB 다.

### 로드밸런서 요구 사항 (배포 시)

- 프론트 클라이언트는 기본 전송 방식(HTTP long-polling 으로 시작 → WebSocket 업그레이드)을 쓴다. 서버가 2대 이상이면 polling 단계의 요청들이 같은 서버로 가야 하므로 **sticky session**(Nginx `ip_hash`, 쿠키 기반 등)이 필요하다.
  대안: 클라이언트 `transports: ['websocket']` 고정 — 이 경우 sticky 불필요하지만 WebSocket 이 막힌 네트워크에서 연결 불가.
- `proxy_read_timeout` 은 pingInterval(25s)+pingTimeout(20s)보다 길게 (socket-events.md §8 Nginx 예시).
- 이번 단계에서 실제 로드밸런서·Nginx 구성은 **검증하지 않았다** (E2E 는 클라이언트가 서버 A·B 에 직접 연결).

## 6. 접속 상태 (Presence)

```
presence:sock:{memberId}  ZSET  "{serverId}|{socketId}" → score = 만료 시각(ms)
presence:members          SET   정리 대상 회원
presence:seen:{memberId}  STRING 마지막 접속 종료 시각(ms), 30일
```

- 연결: ZADD(만료 = 지금+60초). 결과 개수가 1 이면 "첫 연결" → 상대에게 `presence:updated { online: true }`.
- 종료: ZREM 후 남은 개수가 0 이면 `seen` 기록 → `{ online: false, lastSeenAt }`. **탭·기기·서버가 여럿이어도 마지막 하나가 닫힐 때만** 오프라인.
- heartbeat(20초): 각 서버가 자기 소켓 항목의 만료를 연장. sweep(15초): 만료가 지난 항목(= 서버가 비정상 종료돼 연장 못 한 항목)을 지우고, **실제로 지운 서버만** 오프라인을 알린다(중복 알림 방지).
- 판단 기준: 유효 항목(score > now)이 하나라도 있으면 온라인. 가짜 온라인 표시 없음.
- Redis 장애: 서버 메모리 Map 으로 대체(그 서버 소켓만 앎). 복구되면 다음 heartbeat 가 살아 있는 소켓을 다시 등록한다.
- 상대에게만 전달: `presence:updated` 는 함께 채팅방이 있는 회원의 `user:{id}` 로만 보낸다.

## 7. 보안·제한

| 항목 | 값 | 위치 |
|---|---|---|
| Origin | `WEB_ORIGIN` 목록만 | `allowRequest` |
| 소켓 메시지 최대 크기 | 16KB (`maxHttpBufferSize`) — 초과 시 서버가 연결 종료 | adapter |
| 연결 수립 제한 시간 | 10초 (`connectTimeout`) | adapter |
| 회원당 동시 연결 | 10개 (모든 서버 합계) | 미들웨어 |
| 연결당 이벤트 | 10초에 60건 (입력 중 이벤트 제외) | `guard()` |
| 메시지 전송 | 회원당 10초 10건 (Redis, 장애 시 서버 메모리) | ChatService |
| 메시지 길이 | 1000자 (`MESSAGE_TOO_LONG`) | ChatService |
| 입력 중 | 서버 1초 간격 | Gateway |
| 로그 | Correlation ID(`connId#seq`)와 회원 id 만. 메시지 본문·토큰·쿠키 없음. Prisma 오류는 종류·코드만(`describeError`) | Gateway |

## 8. 모니터링

`GET /api/health/realtime` (관리자 또는 `REALTIME_METRICS_OPEN=true`):

```json
{ "since": "…", "counters": { "connections": 0, "authFailures": 0, "messageSaved": 0, "messageDuplicate": 0,
  "messageConflict": 0, "messageFailed": 0, "eventRateLimited": 0, "adapterPublishErrors": 0,
  "crossServerFallbacks": 0, "presenceSweepOffline": 0, "connectionRejectedLimit": 0, … },
  "sendAckMs": { "samples": 0, "p50": null, "p95": null },
  "redisAdapter": { "enabled": true, "pub": true, "sub": true } }
```

값은 **서버 프로세스별**(재시작 시 초기화)이며 서버 간 합산하지 않는다. 운영에서는 수집기(Prometheus 등)를 붙여야 하며 이번 단계에서는 구성하지 않았다.

## 9. 설정 (`backend/.env.example`)

| 변수 | 기본 | 설명 |
|---|---|---|
| `SOCKET_REDIS_ADAPTER` | `true` | `false` 면 서버 1대용 메모리 adapter |
| `SOCKET_ADAPTER_KEY` | `timemate:socket.io` | Pub/Sub 채널 접두어 — 환경마다 다르게 |
| `REALTIME_METRICS_OPEN` | `false` | `true` 면 로그인 회원 누구나 지표 조회 (개발·테스트용) |
