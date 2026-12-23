# Time Coin 결제·정산 아키텍처 (STEP 15)

> STEP 8에서 만든 코인 잠금·정산 구조를 그대로 쓰고, 그 위에 재시도·멱등성·Outbox·지표·정합성 점검을 더했다.
> 현금 결제는 없다. Time Coin 은 서비스 안에서만 쓰는 정수 단위(1 TC = 1시간)다.

## 1. 원칙

| 원칙 | 구현 위치 |
|---|---|
| 잔액은 백엔드에서만 바뀐다 | `WalletService` 만 `tbl_wallet` 을 UPDATE. Controller·Gateway·프론트는 잔액을 쓰지 않는다 |
| MySQL 이 최종 기준 | 잔액·잠금·정산·멱등성 기록·이벤트 모두 MySQL. Redis TTL 로 중복을 막지 않는다 |
| 정수 계산만 | 금액 = `durationMinutes / 60` (60분 단위만 허용), `assertCoinAmount` 로 1~1000 정수 확인. Float 없음 |
| 한 작업 = 한 트랜잭션 | `PaymentTransaction.run()` 안에서 예약·지갑·원장·이력·이벤트·멱등성 기록을 함께 커밋 |
| 중복 정산 방지는 DB 제약 | `CoinLock.bookingId`·`Settlement.bookingId`·원장 `idempotencyKey`·멱등성 `(memberId, operation, key)` UNIQUE |
| 소켓에서 결제하지 않는다 | 결제는 REST 만. 소켓은 커밋 후 "바뀌었다" 신호만 보낸다 |

## 2. 구성 요소

```
Browser ──HTTP (Idempotency-Key)──▶ BookingController ──▶ TradeService
                                                       │
                                                       ▼
                                           PaymentTransaction.run()
                                 ┌──────────── MySQL 트랜잭션 (READ COMMITTED, 10초) ────────────┐
                                 │ IdempotencyService.begin  (PROCESSING 기록 / 저장된 결과 반환) │
                                 │ BookingRepository.lockBooking (SELECT … FOR UPDATE)            │
                                 │ WalletService.lockWallets   (memberId 오름차순 FOR UPDATE)     │
                                 │ WalletService.lock/refund/settle (조건부 UPDATE + 원장)        │
                                 │ booking 조건부 상태 변경 + 상태 이력 + 시스템 메시지          │
                                 │ OutboxService.add            (tbl_outbox_event INSERT)         │
                                 │ IdempotencyService.complete  (COMPLETED + 결과)               │
                                 └──────────────────────────── COMMIT ──────────────────────────────┘
                                                       │ 커밋 후
                                                       ▼
                         OutboxService.kick() / 1초 폴링 ── claim (FOR UPDATE SKIP LOCKED)
                                                       │
                                                       ▼
                         TradeEvents.emit ─▶ ChatGateway ─▶ Socket.IO(user:{id}) ─▶ Redis adapter ─▶ 모든 서버
                                          └▶ NotificationTriggers (알림, history 키로 중복 방지)
```

| 파일 | 역할 |
|---|---|
| `backend/src/service/payment/payment-transaction.service.ts` | 트랜잭션 실행기. 재시도(교착·잠금 대기·쓰기 충돌, 최대 3회), 오류 코드 변환, 지표·로그 |
| `backend/src/service/payment/idempotency.service.ts` | Idempotency-Key 검증·요청 해시·기록 |
| `backend/src/service/payment/outbox.service.ts` | Transactional Outbox 기록·발행 워커 |
| `backend/src/service/payment/payment-metrics.service.ts` | 카운터·처리 시간·Outbox 지연 (메모리, 서버별) |
| `backend/src/service/payment/reconciliation.service.ts` | 읽기 전용 정합성 점검 (매일 04:10 KST + 관리자 API) |
| `backend/src/controller/payment/payment-admin.controller.ts` | `GET /api/health/payments`, `GET /api/admin/payments/reconciliation` |
| `backend/src/common/exception/payment.exception.ts` | 오류 코드 → HTTP 상태, `code`·`retryable` |
| `backend/src/service/booking/trade.service.ts` | 확정·완료·취소·신고 규칙 (STEP 8 정책 그대로) |
| `backend/src/service/wallet/wallet.service.ts` | 잔액을 바꾸는 유일한 곳. 원장에 `transactionId` 기록 |
| `frontend/src/lib/api/bookings.ts`, `components/bookings/TradeActions.tsx` | Idempotency-Key 생성·재사용, "결과 확인" 흐름 |
| `frontend/src/lib/realtime/payment-events.ts` | 소켓 이벤트 중복(eventId)·역순(version) 걸러내기 |

## 3. DB 변경 (추가만)

마이그레이션 `backend/prisma/migrations/20261224000000_step15_payment_reliability`. 기존 행·제약은 바꾸지 않았다.

| 변경 | 내용 |
|---|---|
| `tbl_coin_ledger.transactionId` | VARCHAR(36) NULL + 인덱스. 한 작업에서 나온 원장(예: 정산 차감·적립)을 묶는다. STEP 14 이전 행은 NULL |
| `tbl_idempotency_record` | (memberId, operation, idempotencyKey) UNIQUE, requestHash(sha256), status PROCESSING/COMPLETED, result JSON, transactionId |
| `tbl_outbox_event` | eventId(UUID) UNIQUE, eventType, aggregate(booking id·version), payload JSON, status PENDING/PROCESSING/PUBLISHED/FAILED, attempts, availableAt, claimedBy/Until, lastError |

적용 순서: 테스트 DB(`timemate_test`) → 통합 테스트 통과 → 개발 DB(`timemate`). 둘 다 `prisma migrate deploy`.
멱등성·Outbox 기록은 지우지 않고 쌓는다 (보관 기간·정리 정책은 미정).

## 4. 실시간 이벤트

- 이벤트는 거래 트랜잭션 안에서 `tbl_outbox_event` 에 저장된다 → 롤백되면 이벤트도 없다.
- 커밋한 서버가 바로 `kick()` 으로 발행하고, 모든 서버가 1초마다 남은 이벤트를 가져간다.
  `OUTBOX_WORKER_ENABLED=false` 인 서버의 이벤트도 다른 서버가 발행한다 (E2E 로 확인).
- 여러 서버가 같은 행을 동시에 가져가지 않도록 `FOR UPDATE SKIP LOCKED` + `claimedBy`. 30초 안에 끝내지 못하면 다른 서버가 다시 가져간다.
- 전달은 **최소 1회**다. 같은 이벤트가 두 번 올 수 있으므로
  - 페이로드에 `eventId`, `version`(상태 이력 id), `status`, `occurredAt` 을 넣고
  - 프론트는 `eventId` 중복과 더 작은 `version` 을 무시하며
  - 이벤트 값으로 화면 숫자를 바꾸지 않고 REST 로 다시 조회한다. 이벤트를 다시 발행해도 코인은 변하지 않는다.
- 발행 실패: 대기 `min(2^시도 초, 60초)` 후 재시도, 10회 실패하면 `FAILED` (자동 삭제 없음).

## 5. 관측

- 로그: `booking.confirm booking=12 member=3 tx=<uuid> ok 85ms` 형식. 본문·잔액·JWT·Idempotency-Key 는 남기지 않는다.
- `GET /api/health/payments`: 카운터(requests, succeeded, failed, idempotentReplays, txRetries, deadlocks, lockWaitTimeouts, transactionConflicts, insufficientBalance, duplicateBlocked, locks, settlements, refunds, outbox*), 작업별 p50/p95/max, Outbox 지연, 워커 상태, 미발행 건수. **서버별 메모리 값**이며 재시작하면 0부터 다시 센다.
- `GET /api/admin/payments/reconciliation`: 아래 점검 결과. 자동으로 고치지 않는다.

| 점검 | 의미 |
|---|---|
| negative_balance | 음수 잔액 |
| locked_vs_active_locks | 지갑 잠금 잔액 ≠ LOCKED 상태 CoinLock 합계 |
| ledger_vs_wallet | 지갑 잔액 ≠ 원장 합계 |
| lock_vs_required_coin | 잠금 금액 ≠ 예약 필요 코인 |
| lock_state_vs_trade | 예약 상태와 잠금 상태 불일치 |
| confirmed_without_lock | 확정·분쟁인데 잠금 없음 |
| completed_without_settlement | 완료인데 정산 없음 |
| settle_and_refund | 같은 거래에 정산과 반환이 모두 있음 |
| settlement_amount_mismatch | 정산 금액 ≠ 잠금 금액 |
| total_supply | 보유 합계 ≠ 초기 지급 합계 − 탈퇴 소멸 합계 |
