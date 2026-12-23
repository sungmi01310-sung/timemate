# TIMEMATE Socket.IO 이벤트 명세 (STEP 14 기준)

STEP 7 이벤트 이름은 바꾸지 않았다. STEP 14 에서 **추가된 필드·오류 코드**는 ★ 로 표시한다.
커뮤니티(`community:*`, `post:*`, `comment:*`, `group:*`, `challenge:*`)와 알림(`notification:*`) 상세는 [socket-events.md](socket-events.md) 참고.

- 연결: `io(API 출처, { path: '/socket.io', withCredentials: true })` — 인증은 HttpOnly 쿠키 `accessToken` 만
- 타입 원본: 서버 `backend/src/type/chat.type.ts` ↔ 프론트 `frontend/src/lib/chat/types.ts`

## 1. 연결 거절 (`connect_error`)

```ts
err.message: string
err.data: { code: ChatErrorCode; retryable: boolean }   // ★ retryable
```

| code | 원인 | 클라이언트 |
|---|---|---|
| `UNAUTHENTICATED` | 쿠키 없음·로그아웃된 토큰·정지/탈퇴 회원·Redis 확인 불가 | 로그인 상태 재확인 |
| `AUTH_EXPIRED` | Access Token 검증 실패 — **만료와 서명 위조를 구분하지 않는다**(STEP 7 설계: 공격자에게 판정 근거를 주지 않음) | refresh 1회 → 재연결, 2회 넘게 실패하면 `auth_failed` (위조 토큰은 refresh 도 실패) |
| `RATE_LIMITED` ★ | 회원 동시 연결 10개 초과 | 안내, 30초 뒤 재시도 |
| (Origin 불일치) | `allowRequest` 거절 — data 없음 | — |

## 2. ACK 형식

```ts
type ChatAck<T> =
  | { ok: true; data: T }
  | { ok: false; code: ChatErrorCode; message: string; retryable: boolean };  // ★ retryable
```

| code | 의미 | retryable |
|---|---|---|
| `UNAUTHENTICATED` | 인증 실패 | false |
| `AUTH_EXPIRED` | 토큰 만료 (곧 연결 종료) | true (refresh 후) |
| `NOT_FOUND` | 방 없음 또는 참여자 아님 (구분하지 않음) | false |
| `VALIDATION` | 형식 오류 (roomId 가 양의 정수가 아님, content 가 문자열이 아님, 빈 메시지, clientMessageId 형식) | false |
| `MESSAGE_TOO_LONG` ★ | 앞뒤 공백 제거 후 1000자 초과 | false |
| `MESSAGE_CONFLICT` ★ | 같은 `clientMessageId` 로 **다른 내용 또는 다른 방** 전송 | false |
| `RATE_LIMITED` | 회원 10초 10건 초과 / 연결당 10초 60이벤트 초과 | true |
| `ROOM_CLOSED` | 거절·취소된 거래 (읽기 전용) | false |
| `DATABASE_ERROR` ★ | DB 저장 실패 (저장되지 않음) | true |
| `INTERNAL` | 그 밖의 서버 오류 | true |

클라이언트 전용: `TIMEOUT`(ACK 10초 초과), `OFFLINE`(연결 없음) — 둘 다 **결과를 모르는** 상태로 보고 재연결 시 같은 `clientMessageId` 로 자동 재전송한다.

## 3. 클라이언트 → 서버

| 이벤트 | payload | ACK data | 제한 |
|---|---|---|---|
| `chat:join` | `{ roomId: number }` | `ChatJoinedEvent` | 참여자만, 연결당 이벤트 제한 |
| `chat:leave` | `{ roomId }` | `{ roomId }` | |
| `message:send` | `{ roomId, content, clientMessageId }` | `{ message: ChatMessage, duplicate: boolean }` | 회원 10초 10건, 1000자, `clientMessageId` = `[A-Za-z0-9_-]{8,64}` |
| `message:read` | `{ roomId, lastReadMessageId }` | `{ lastReadMessageId, unreadTotal }` | 앞으로만 이동 (뒤로 가는 값은 현재 값 유지) |
| `typing:start` / `typing:stop` | `{ roomId }` | 오류일 때만 ACK | 입장한 방만, 서버 1초 간격, 연결당 이벤트 제한 **제외** |
| `community:join` / `community:leave` | `{ postId }` | STEP 9 | |

payload 에 넣은 `senderId`·`userId`·`memberId`·`type` 은 무시된다.

## 4. 서버 → 클라이언트

| 이벤트 | 대상 | payload |
|---|---|---|
| `chat:joined` | 입장한 소켓 | `{ roomId, lastMessageId, counterpartOnline, counterpartLastReadMessageId, counterpartLastSeenAt ★ }` |
| `message:new` | `chat:{roomId}` (보낸 소켓 제외 — 보낸 소켓은 ACK 로 받음) | `ChatMessage` (상대에게는 `clientMessageId: null`) |
| `message:read` | `chat:{roomId}` | `{ roomId, memberId, lastReadMessageId }` — 앞으로 이동했을 때만 |
| `typing:updated` | `chat:{roomId}` (본인 제외) | `{ roomId, memberId, typing }` — 전송·퇴장·**연결 끊김 시 서버가 false 전송** ★ |
| `presence:updated` | 함께 방이 있는 상대 `user:{id}` | `{ memberId, online, lastSeenAt? ★ }` — KST ISO(`+09:00`) |
| `chat:updated` | `user:{id}` | `{ room: ChatRoomSummary, unreadTotal }` |
| `trade:updated` | 거래 당사자 `user:{id}` | `{ bookingId, roomId, event, eventId, version, status, occurredAt }` |
| `wallet:updated` | 해당 회원 `user:{id}` **만** | `{ reason: 'trade', bookingId ★, eventId, version, status, occurredAt }` — **잔액 숫자 없음**, 받으면 `GET /api/wallet/me` |
| `notification:*` | 본인 `user:{id}` | STEP 11 |
| `chat:error` | 해당 소켓 | `{ code, message }` — 끊기 직전 |

> STEP 15: 거래·지갑 이벤트는 Transactional Outbox 워커가 커밋 후 발행한다(최소 1회 전달). `eventId` 로 중복을, `version`(상태 이력 id, 예약별 증가)으로 순서 역전을 걸러낸다 — 프론트 `lib/realtime/payment-events.ts`. 자세한 내용은 `PAYMENT_ARCHITECTURE.md`.

`trade:updated.event`: `booking.requested` · `booking.accepted` · `booking.rejected` · `trade.confirmed` · `trade.completionRequested` · `trade.completed` · `trade.cancelled` · `trade.disputed`

## 5. 클라이언트 연결 상태 (`chatStore.connection`) ★

| 상태 | 화면 표시 | 진입 |
|---|---|---|
| `idle` | (없음) | 로그아웃·연결 전 |
| `connecting` | 연결하는 중 | 첫 연결 |
| `connected` | 실시간 연결됨 | `connect` |
| `reconnecting` | 다시 연결하는 중 | 자동 재연결 중 (1초→최대 10초 간격) |
| `disconnected` | 인터넷 연결 없음 | 브라우저 `offline` 이벤트 |
| `auth_failed` | 인증 실패 | refresh 반복 실패, 세션 만료 |
| `error` | 연결 오류 | 서버가 재시도하지 않는 거절 → 30초 뒤 재시도 |

채팅방이 오프라인이면 헤더에 "· N분 전 접속"(`counterpartLastSeenAt`)을 보여 준다.

## 6. REST 보조 경로

| 메서드 | 경로 | 실시간과의 관계 |
|---|---|---|
| GET | `/api/chat/rooms/:id/messages?after={id}&limit=50` | 재연결 후 놓친 메시지 복구 (id 오름차순) |
| GET | `/api/chat/rooms/:id/messages?before={id}` | 이전 메시지 |
| GET | `/api/chat/rooms/:id` | `counterpartOnline`, `counterpartLastSeenAt` ★ |
| POST | `/api/chat/rooms/:id/read` | 소켓 없이 읽음 |
| GET | `/api/wallet/me` | `wallet:updated` 를 받은 뒤 서버 잔액 조회 |
| GET | `/api/health/realtime` ★ | 실시간 지표 (관리자 또는 `REALTIME_METRICS_OPEN=true`) |
