# 결제 트랜잭션·멱등성·오류 코드 (STEP 15)

## 1. 트랜잭션 순서

모든 코인 이동은 `PaymentTransaction.run(ctx, fn)` 한 번 = MySQL 트랜잭션 하나다 (READ COMMITTED, timeout 10초).

1. (Idempotency-Key 가 있으면) 멱등성 기록 조회 → 있으면 저장된 결과를 그대로 반환하고 끝. 없으면 `PROCESSING` 기록 INSERT
2. `transactionId` (UUID) 생성
3. 예약 행 잠금 `SELECT … FOR UPDATE` → 당사자·상태·시각 검증
4. 지갑 행 잠금 (memberId 오름차순 — 교착 방지)
5. 잔액 변경: 조건부 UPDATE (`availableBalance >= n` 등) + CoinLock/Settlement + 원장(`transactionId` 포함)
6. 예약 상태 조건부 UPDATE (`WHERE status = 이전 상태`) — 0건이면 `TRANSACTION_CONFLICT`
7. 상태 이력 + 채팅 시스템 메시지
8. Outbox 이벤트 INSERT (버전 = 상태 이력 id)
9. 멱등성 기록 `COMPLETED` + 결과
10. COMMIT → `outbox.kick()`

어느 단계에서 실패해도 전부 롤백된다 (E2E G: 원장 INSERT 실패 시 잔액·잠금·상태·이력·Outbox·멱등성 기록 모두 그대로).

## 2. 재시도

| 오류 | 처리 |
|---|---|
| 교착 상태 (MySQL 1213) · 잠금 대기 초과 (1205) · Prisma 쓰기 충돌 (P2034) | 트랜잭션 전체를 처음부터 다시 실행. 최대 3회, 대기 `30ms × 2^(n-1) + 0~30ms`. 그래도 실패하면 `TRANSACTION_CONFLICT` (retryable) |
| 연결 오류 (P1001·P1002·P1008·P1017·P2024 등) | 재시도하지 않음 → `DATABASE_ERROR` 503. 커밋 여부를 모르므로 클라이언트가 같은 키로 다시 보내 결과를 확인 |
| 원장·잠금·정산 UNIQUE 충돌 (P2002) | `TRANSACTION_CONFLICT` — 다른 요청이 이미 같은 작업을 끝냄 |
| 업무 오류 (잔액 부족 등) | 재시도하지 않음 |

이전 시도에서 읽은 잔액을 재사용하지 않는다 (매번 다시 잠그고 다시 읽는다).

## 3. 멱등성 (Idempotency-Key)

- 대상: `POST /bookings/:id/confirm`, `POST /bookings/:id/complete`, `PATCH /bookings/:id/cancel`
- 헤더 `Idempotency-Key`: 선택, 형식 `[A-Za-z0-9_-]{8,64}` (프론트는 `crypto.randomUUID()`). 형식이 틀리면 400 `IDEMPOTENCY_KEY_INVALID`
- 범위: `(회원, 작업, 키)` — 다른 회원이 같은 키를 써도 섞이지 않는다
- 요청 해시: sha256(작업 + 예약 id + 본문(취소 사유)). 같은 키에 다른 내용이면 422 `IDEMPOTENCY_CONFLICT`
- 같은 키 재전송 → 저장된 결과 + 응답 헤더 `Idempotent-Replayed: true`. 코인은 움직이지 않는다
- 같은 키 동시 요청 → 두 번째 INSERT 가 UNIQUE 인덱스에서 첫 트랜잭션 종료를 기다리고, 커밋되면 P2002 → 트랜잭션 밖에서 저장된 결과를 읽어 반환 (E2E: 같은 키 50건 → 실제 실행 1건)
- 실패한 요청은 기록도 롤백되므로 같은 키로 다시 시도할 수 있다
- 키가 없어도 안전하다: 상태 전환 규칙 + DB UNIQUE 로 중복 이동은 막힌다 (E2E: 키 없이 100건 → 1건 성공). 키는 "같은 요청의 결과를 다시 받기" 위한 것이다

### 프론트 동작 (`TradeActions.tsx`)

- 모달을 열 때마다 새 키. 같은 동작·같은 사유로 다시 누르면 같은 키를 재사용, 사유를 바꾸면 새 키
- 네트워크 오류·503 → 성공으로 표시하지 않는다. `GET /bookings/:id` 로 다시 조회해 버튼이 사라졌으면(서버에서 처리됨) "처리된 것을 확인했어요", 아니면 모달·키를 유지하고 "다시 시도" (같은 키 → 한 번만 처리)
- 잔액은 처리 후 `refreshWallet()` 로 서버 값을 다시 받는다

## 4. 오류 응답

기존 형식에 `code`·`retryable` 만 더했다. 기존 클라이언트는 `message` 만 읽어도 된다.

```json
{ "statusCode": 409, "message": "사용 가능한 Time Coin 이 부족해요. (필요 2 TC / 사용 가능 1 TC)", "error": "CONFLICT", "code": "INSUFFICIENT_BALANCE", "retryable": false }
```

| code | HTTP | retryable | 언제 |
|---|---|---|---|
| INSUFFICIENT_BALANCE | 409 | – | 확정 시 사용 가능 코인 부족 |
| INVALID_COIN_AMOUNT | 400 | – | 금액이 1~1000 정수가 아님 (서버 내부 검증) |
| INVALID_TRADE_STATUS | 409 | – | 현재 상태에서 할 수 없는 동작 (시작 전 완료 확인, 시작 후 취소 등) |
| TRADE_NOT_FOUND | 404 | – | 없는 거래 또는 당사자가 아님 (존재 여부를 알려주지 않음) |
| FORBIDDEN | 403 | – | 제공자가 확정, 제공자가 확정 전 취소 |
| COIN_ALREADY_LOCKED | 409 | – | 이미 확정된 거래를 다시 확정 |
| ALREADY_SETTLED | 409 | – | 정산된 거래를 취소·신고 |
| ALREADY_REFUNDED | 409 | – | 이미 반환된 거래를 다시 취소, 취소된 거래 완료 확인 |
| IDEMPOTENCY_CONFLICT | 422 | – | 같은 키, 다른 내용 |
| IDEMPOTENCY_KEY_INVALID | 400 | – | 키 형식 오류 |
| TRANSACTION_CONFLICT | 409 | ✓ | 동시 요청 경쟁·재시도 한도 초과 |
| DATABASE_ERROR | 503 | ✓ | DB 연결 오류 — 결과 확인 필요 |

5xx 응답에는 DB 내부 문구를 넣지 않는다 (E2E G 에서 확인).

## 5. 원장

| 작업 | 원장 idempotencyKey | type | transactionId |
|---|---|---|---|
| 초기 지급 | `grant:initial:{memberId}` | INITIAL_GRANT | 새 UUID |
| 확정 | `lock:{bookingId}` | LOCK | 요청 트랜잭션 |
| 취소 반환 | `refund:{bookingId}` | REFUND | 요청 트랜잭션 |
| 정산 | `settle-out:{bookingId}`, `settle-in:{bookingId}` | SETTLE_SPEND, SETTLE_EARN | 두 행이 같은 값 |
| 탈퇴 소멸 | `withdraw:forfeit:{memberId}` | WITHDRAWAL_FORFEIT | 새 UUID |

원장은 추가만 한다 (수정·삭제 API 없음).
