# TIMEMATE 메시지 신뢰성 — 저장 · ACK · 중복 · 순서 · 복구 (STEP 14)

## 1. 보장하는 것과 하지 않는 것

| 보장 | 방법 |
|---|---|
| 성공 ACK = DB 에 저장됨 | 트랜잭션 커밋 뒤에만 `{ ok: true }` 반환, 실패는 저장 없음 + 실패 ACK |
| 한 번 보낸 메시지는 최대 1건 저장 (재전송·동시 전송 포함) | `UNIQUE(senderId, clientMessageId)` + 충돌 시 재조회 |
| 같은 식별자에 다른 내용은 거절 | `MESSAGE_CONFLICT` |
| 방 안의 id 순서 = 커밋 순서 | 방 행 잠금(`SELECT … FOR UPDATE`) 후 INSERT |
| 끊긴 동안 놓친 메시지 복구 | 재연결 후 `after` 커서 REST 조회 (DB 기준) |
| 화면 중복 없음 | 클라이언트가 메시지 id(+보낸 메시지는 clientMessageId)로 병합 |

| 보장하지 않음 | 이유·대응 |
|---|---|
| 소켓 실시간 전달 자체 (at-most-once) | Socket.IO 는 전달 확인이 없다. 놓친 것은 재연결·방 입장 시 REST 로 복구 |
| Redis 장애 중 **다른 서버** 사용자에게 실시간 전달 | 저장은 되고 같은 서버 사용자는 받음. 다른 서버 사용자는 다음 재연결·재조회 때 받음 |
| 서버가 커밋 직후 죽었을 때의 실시간 알림 | 메시지는 저장됨. 보낸 쪽은 ACK 를 못 받아 `TIMEOUT` → 같은 id 로 재전송 → `duplicate: true` 로 확정 |

## 2. 전송 흐름

```
클라이언트                                서버 (ChatGateway → ChatService)              MySQL
clientMessageId = randomUUID()
화면에 "전송 중" 말풍선
emit('message:send', …, ack 10초) ──▶  guard: 만료·연결당 이벤트 제한
                                        형식 검사 (roomId·content·clientMessageId)
                                        1000자 초과 → MESSAGE_TOO_LONG
                                        참여자·방 상태 확인 (아니면 NOT_FOUND / ROOM_CLOSED)
                                        같은 (보낸이, clientMessageId) 있으면 ──▶ 비교 (§3)
                                        전송 제한 10초 10건
                                        트랜잭션 { 방 행 잠금 → INSERT → 방 갱신 } ──▶ COMMIT
                         ◀── ACK ok    (커밋 후)
                                        to(chat:{room}).emit('message:new')  (보낸 소켓 제외)
                                        chat:updated · 알림 (ACK 를 기다리게 하지 않음)
"전송 중" → 저장된 메시지(id)로 교체
```

## 3. 중복·충돌 처리 (DB 제약 기반)

`findFirst` 로 미리 확인하는 것만으로는 두 요청이 동시에 "없음"을 보고 둘 다 INSERT 할 수 있다. 최종 판정은 DB UNIQUE 제약이 한다.

1. 기존 메시지 조회 → 있으면 `sameRequest` 비교
2. 없으면 INSERT 시도
3. INSERT 가 `P2002`(UNIQUE 위반) → **다른 요청이 먼저 저장했다** → 다시 조회 → `sameRequest` 비교

`sameRequest`: 같은 방 **이고** 같은 내용(앞뒤 공백 제거 후)

| 결과 | ACK |
|---|---|
| 같음 | `{ ok: true, data: { message: 기존 메시지, duplicate: true } }` — 상대에게 다시 보내지 않음 |
| 다름 (내용 또는 방) | `{ ok: false, code: 'MESSAGE_CONFLICT', retryable: false }` — 기존 메시지는 그대로 |

E2E 검증: 같은 id 를 서버 A·B 에 동시에 5번 → 저장 1건, 다섯 ACK 모두 같은 메시지 id, `duplicate: false` 는 정확히 1개.

## 4. 순서 (커서 누락 방지)

문제: AUTO_INCREMENT id 는 INSERT 시점에 정해지고 커밋은 나중이다. 트랜잭션 T1(id 101)이 T2(id 102)보다 늦게 커밋되면,
그 사이 `after=100` 으로 조회한 클라이언트는 102 만 보고 커서를 102 로 옮겨 101 을 영원히 놓친다.

해결: `createTextMessage`·`writeSystemMessage` 가 INSERT 전에 `SELECT id FROM tbl_chat_room WHERE id = ? FOR UPDATE` 로 **방 행을 잠근다**.
같은 방의 INSERT 는 직렬화되어 id 순서 = 커밋 순서가 된다. 다른 방끼리는 서로 막지 않는다.

E2E 검증: 서버 A·B 에서 A·B 회원이 20건을 동시에 보내는 동안 5ms 간격으로 `after` 커서를 따라간 결과 = DB 의 id 목록 (누락·역순 0).

## 5. 재연결·복구 (클라이언트)

| 상황 | 동작 |
|---|---|
| 소켓 재연결 (`connect`) | 열린 방 다시 `chat:join` → `GET messages?after={마지막 저장 id}` 반복(최대 5페이지, 넘치면 최신부터 다시) → 목록·안 읽은 수·지갑·거래 패널 재조회 |
| 결과를 모르는 메시지 (`TIMEOUT`·`OFFLINE`·`AUTH_EXPIRED`) | "실패(재시도 가능)"로 두고 **재연결 직후 같은 clientMessageId 로 자동 재전송** → 이미 저장됐으면 duplicate 로 확정, 아니면 이번에 저장 |
| 확실히 실패한 메시지 (`retryable: true` — `RATE_LIMITED`·`DATABASE_ERROR`·`INTERNAL`) | 재전송 버튼 |
| 재시도해도 안 되는 메시지 (`retryable: false` — `MESSAGE_TOO_LONG`·`MESSAGE_CONFLICT`·`VALIDATION`·`NOT_FOUND`·`ROOM_CLOSED`) | 재전송 버튼 없음, 사유 표시 |
| 토큰 만료 | refresh 1회 → 재연결. 2회 넘게 실패하면 `auth_failed` (루프 방지) |
| 서버 재시작 | 클라이언트 자동 재연결 → 위와 동일 (E2E: 서버 B 재시작 중 보낸 메시지를 재연결 후 REST 로 복구) |

## 6. 읽음

- `lastReadMessageId` 는 **앞으로만** 이동(`UPDATE … WHERE lastReadMessageId < ?` 형태). 늦게 도착한 과거 값은 무시하고 현재 값을 돌려준다.
- 실제로 이동했을 때만 `message:read` 를 방에 전파 → 다른 서버의 상대도 받음(E2E 확인).

## 7. 거래·코인 이벤트

- 코인 잠금·반환·정산은 `TradeService` 의 MySQL 트랜잭션에서만 일어난다. 커밋 후 `TradeEvents` 가 발행되고 Gateway 는 알리기만 한다.
- `wallet:updated` 에는 잔액 숫자를 넣지 않는다 → 받은 쪽이 `GET /api/wallet/me` 로 서버 값을 읽는다. 본인 `user:{id}` 방에만 보낸다(E2E: 제3자 미수신).
- 시스템 메시지는 상태 이력과 같은 트랜잭션에서 만들고 `systemEventId` UNIQUE 로 중복을 막는다. 실시간 전달은 커밋 후.
- **한계 (STEP 15 과제)**: 커밋과 이벤트 발행 사이에 프로세스가 죽으면 그 이벤트(실시간 알림)는 사라진다. 데이터는 맞지만 상대 화면은 재연결·재조회 전까지 갱신되지 않는다.
  알림은 5분 주기 스케줄러가 상태 이력을 다시 훑어 보완한다(STEP 11). 결제 연동 시에는 Transactional Outbox(이벤트를 같은 트랜잭션에 기록 → 별도 발행)를 권장한다.

## 8. Redis 의 역할 (메시지 저장소 아님)

| 키 | 용도 | 장애 시 |
|---|---|---|
| Pub/Sub (`SOCKET_ADAPTER_KEY#…`) | 서버 간 이벤트 전달 | 같은 서버에만 전달, publish 실패 흡수 |
| `presence:*` | 접속 상태 | 서버 메모리로 대체, 복구 후 heartbeat 재등록 |
| 전송 제한 카운터 | 10초 10건 | 서버 메모리 카운터로 대체 |
| 블랙리스트·revoked-before | 로그아웃 토큰 | **새 연결 거절**(fail-closed). 이미 연결된 소켓은 유지 |

메시지 본문은 Redis 에 쓰지 않는다.
