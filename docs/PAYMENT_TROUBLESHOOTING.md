# 결제·정산 문제 해결 (STEP 15)

## 1. 먼저 볼 것

| 확인 | 방법 |
|---|---|
| 서버·DB·Redis 상태 | `GET /api/health` → `mysql`, `redis` |
| 결제 지표 | `GET /api/health/payments` (관리자) — failed, transactionConflicts, deadlocks, outboxBacklog |
| 정합성 | `GET /api/admin/payments/reconciliation` (관리자) — `issues` 가 비어 있어야 정상 |
| 특정 요청 | 서버 로그에서 `[Payment] booking.confirm booking=<id>` 검색 → `tx=<uuid>` 로 원장 `transactionId` 조회 |

## 2. 증상별

| 증상 | 원인 | 조치 |
|---|---|---|
| 409 `INSUFFICIENT_BALANCE` | 사용 가능 코인 부족 (다른 거래 확정으로 잠겼을 수 있음) | 정상 동작. `/wallet/me` 로 잔액 확인 |
| 409 `TRANSACTION_CONFLICT` 가 자주 남 | 같은 거래에 동시 요청이 몰림, 또는 교착 재시도 3회 초과 | 같은 Idempotency-Key 로 다시 시도. `deadlocks`·`lockWaitTimeouts` 지표 확인 |
| 503 `DATABASE_ERROR` | DB 연결 끊김 — 커밋 여부 모름 | 같은 키로 다시 보내면 처리됐을 때 저장된 결과가 온다. 프론트는 자동으로 상세를 다시 조회 |
| 503 (code 없음) | Redis 장애 — 인증이 fail-closed 로 막음 (결제까지 가지 않음, 코인 변화 없음) | Redis 복구 후 다시 시도 |
| 422 `IDEMPOTENCY_CONFLICT` | 같은 키로 다른 내용(취소 사유 등)을 보냄 | 새 키로 보낸다. 프론트는 사유가 바뀌면 새 키를 만든다 |
| 화면이 바로 안 바뀜 | Outbox 발행 지연 또는 워커 꺼짐 | 지표 `outboxBacklog`, `outboxWorker` 확인. 최소 한 서버는 `OUTBOX_WORKER_ENABLED=true` 여야 한다. 새로고침하면 REST 로 최신 상태 |
| 같은 알림·이벤트가 두 번 | 최소 1회 전달 (서버 종료·재발행) | 프론트는 eventId·version 으로 거른다. 알림은 history 키로 중복 저장되지 않는다. 코인은 변하지 않는다 |
| Outbox `FAILED` 행 | 10회 연속 발행 실패 | `lastError` 확인 후 원인을 고치고 `status='PENDING', availableAt=NOW()` 로 되돌리면 다시 발행된다 (코인 영향 없음) |
| 정합성 점검에 항목이 나옴 | 데이터 불일치 | 자동 수정하지 않는다. `sampleIds` 로 해당 지갑·예약의 원장·잠금·이력을 확인하고, 수정은 승인 후 원장 기록과 함께 한다 |

## 3. 하지 말 것

- 지갑 잔액을 SQL 로 직접 고치지 않는다 (원장 합계와 어긋나 `ledger_vs_wallet` 에 걸린다).
- 원장·멱등성·Outbox 행을 지우지 않는다.
- `prisma db push` 를 쓰지 않는다 (CHECK 제약이 migration SQL 에만 있다). 스키마 반영은 `prisma migrate deploy`.
- Redis 를 비워서 중복을 해결하려 하지 않는다 — 중복 방지는 MySQL 제약이 한다.

## 4. 테스트 실행

```bash
cd backend
npm run build
docker start timemate-redis-test            # 6381, 테스트 전용
npx vitest run                              # 단위
npm run test:e2e -- test/payment            # 결제 E2E (테스트 DB timemate_test)
node test/payment/payment-load.ts 40        # 성능 측정 (테스트 DB)
```

E2E 는 테스트 DB 이름이 `timemate_test` 가 아니면 시작하지 않는다. 테스트 Redis 컨테이너를 잠시 멈췄다 다시 켜는 시험이 있다 (개발 Redis 는 건드리지 않음).
