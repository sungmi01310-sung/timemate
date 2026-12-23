# 결제·정산 테스트 보고 (STEP 15)

측정일 2026-12-24 · 로컬 PC (Windows 11, Node v26.13.0, MySQL 8.0.46·Redis 7.4 Docker).
여기 적은 숫자는 이 PC 에서 이번에 실제로 실행·측정한 값이다. 운영 환경 성능을 보장하지 않는다.

## 1. 결과 요약

| 구분 | 결과 |
|---|---|
| 백엔드 단위 테스트 (vitest) | **205 / 205 통과** (결제 계층 27건 신규, 거래 서비스 15건 재작성) |
| 결제 통합·동시성·장애 E2E (실제 테스트 DB, 서버 2대) | **19 / 19 통과**, 연속 4회 (아래 3장 참고) |
| 실시간 통신 E2E (STEP 14) | 27 / 27 통과 |
| 백엔드 tsc · oxlint(type-aware) · nest build | 오류 0 |
| 프론트 tsc · eslint · next build | 오류 0 |
| 개발 DB 정합성 (마이그레이션 후·회귀 후) | 모든 점검 0건, 총량 보존 |
| 회귀 스크립트 (개발 DB, 4000) | 아래 5장 — 전부 통과 |

## 2. 단위 테스트 (Mock)

Mock 테스트는 분기·매핑 규칙만 확인한다. 트랜잭션·잠금·동시성은 Mock 으로 검증했다고 보지 않고 3장의 실제 DB 테스트로 확인했다.

| 파일 | 내용 |
|---|---|
| `src/service/payment/payment.spec.ts` (27) | PaymentException 상태·본문, assertCoinAmount, 요청 해시(키 순서 무관), 키 형식, 멱등성 UNIQUE 판별(원장 UNIQUE 와 구분), begin 재응답·충돌, retryKind·연결 오류·backoff 범위, run 분기(성공·교착 3회·교착 후 성공·업무 오류 무재시도·UNIQUE→TRANSACTION_CONFLICT·연결→DATABASE_ERROR·동시 같은 키 재응답·저장 결과 재응답), Outbox 기록 |
| `src/service/booking/trade.service.spec.ts` (15) | 확정·완료·취소·신고의 상태 검증, 잠금 순서, 금액·transactionId 전달, Outbox 이벤트 종류·버전·대상, 오류 코드 |
| `src/service/booking/booking.service.spec.ts` | 신청 생성 시 Outbox 기록(버전 = 첫 이력 id)·kick, 수락·거절 onChanged 콜백 |

단위 테스트를 만들다 실제 결함 1건을 찾아 고쳤다: 멱등성 UNIQUE 판별이 원장 인덱스 이름(`tbl_coin_ledger_idempotencyKey_key`)도 멱등성 충돌로 잘못 인식할 수 있었다.

## 3. 통합·동시성·장애 E2E

`backend/test/payment/payment.e2e-spec.ts` — `npm run test:e2e -- test/payment`

- 서버 프로세스 2대(4002·4003, 일부 시험은 4004·4005 추가)가 같은 테스트 DB `timemate_test`·테스트 Redis(6381)를 쓴다.
- 동시 요청은 서로 독립된 HTTP 요청(별도 커넥션·별도 트랜잭션)이다. 단일 트랜잭션 안의 Promise.all 이 아니다.
- 검증은 API 응답 + 테스트 DB 직접 조회(지갑·원장·잠금·정산·이력·Outbox·멱등성 기록).
- 픽스처(테스트 DB 에서만): 정산 시험을 위해 예약 startAt/endAt 을 10일 과거로 옮김. G 시험은 `tbl_coin_ledger` BEFORE INSERT 트리거를 잠시 만들고(특정 재능 제목만 실패) 바로 지움. 코인 잔액은 직접 바꾸지 않았다.

| # | 시나리오 | 결과 |
|---|---|---|
| A | 확정 → 3→1 / 잠금 2, LOCK 원장 1건 + transactionId | 통과 |
| B | 양측 완료 → 정산, 원장 2건 같은 transactionId, Settlement 1건 | 통과 |
| C | 확정 후 시작 전 제공자 취소 → 전액 반환, RELEASED | 통과 |
| D | 오류 코드 (COIN_ALREADY_LOCKED, FORBIDDEN, TRADE_NOT_FOUND, ALREADY_REFUNDED, ALREADY_SETTLED) | 통과 |
| E | 잘못된 키 → 400, 코인 그대로 | 통과 |
| F | 같은 키 재전송(다른 서버) → 재응답 헤더, LOCK 1건 / 같은 키 다른 사유 → 422 | 통과 |
| G | 원장 INSERT 실패 → 잔액·잠금·상태·이력·Outbox·멱등성 기록 모두 롤백, 내부 문구 비노출, 같은 키 재시도 성공 | 통과 |
| 동시 1 | 3 TC 회원, 2 TC 거래 2건 두 서버 동시 확정 → 1 성공 + 1 INSUFFICIENT_BALANCE, 1/2 | 통과 |
| 동시 2 | 같은 거래 확정 100건 (키 없음) → 1 성공, 나머지 409, LOCK 1건 | 통과 |
| 동시 2-b | 같은 키 확정 50건 → 모두 200, 실제 실행 1건, 기록 1건 | 통과 |
| 동시 3 | 정산 100건(양측 50씩) → 정산 1회, 원장 정산 각 1건, 1/0/5 | 통과 |
| 동시 4 | 완료 vs 문제 신고 (5회) → 하나만 반영, 상태·잠금 일치 | 통과 |
| 동시 5 | 양측 동시 완료 (5회) → 둘 다 200, 정산 1회 | 통과 |
| 동시 6 | 신청자·제공자 동시 취소 20건 → 반환 1회 | 통과 |
| 장애 1 | `OUTBOX_WORKER_ENABLED=false` 서버에서 커밋 → 다른 서버가 발행, 소켓에 eventId·version | 통과 |
| 장애 2 | PUBLISHED → PENDING 되돌림 → 같은 eventId 재전달 2회, 코인·원장 변화 없음 | 통과 |
| 장애 3 | 요청 직후 서버 종료 → 다른 서버에 같은 키 → LOCK 1건, 원장 = 지갑 | 통과 |
| 장애 4 | Redis 중지 → 인증 fail-closed 503 (기존 STEP 5 정책), 코인 변화 없음 → 복구 후 같은 키로 1회 처리 | 통과 |
| 지표 | `/health/payments` 응답, 테스트 DB 전체 정합성 점검 issues 0 | 통과 |

실행 기록: 첫 실행에서 9건 실패. 테스트 코드 문제 2건을 고쳤다.
- 트리거 DDL 은 Prisma 로 실행할 수 없다(1295). 그래서 컨테이너 mysql CLI 로 실행하도록 바꿨다.
- Redis 장애 시 기대값을 기존 fail-closed 정책에 맞췄다.

나머지 7건은 그 시각(00:03:45)에 개발용 compose 컨테이너(`timemate-mysql`, `timemate-redis`)가 함께 재시작되어 DB 연결이 끊긴 것이 원인이었다(docker events 로 확인, 이 작업의 명령이 아님). 이후 4회 연속 19/19.

## 4. 성능 측정

`node backend/test/payment/payment-load.ts 40` — 서버 2대(4012·4013), 테스트 DB, 거래 40쌍을 동시에 처리. 클라이언트 왕복 시간(ms, 응답 후 예약 상세 조회 포함).

| 항목 | 성공 | p50 | p95 | max |
|---|---|---|---|---|
| 확정 40건 동시 | 40/40 | 420 | 425 | 426 |
| 취소·반환 20건 동시 | 20/20 | 255 | 278 | 281 |
| 첫 완료 확인 20건 동시 | 20/20 | 87 | 164 | 179 |
| 정산(두 번째 완료 확인) 20건 동시 | 20/20 | 317 | 361 | 593 |
| 같은 거래 확정 경쟁 50건 | 1 성공 · 49 × 409 COIN_ALREADY_LOCKED | 146 | 194 | 198 |

서버 지표 (같은 실행): 트랜잭션 재시도 0, 교착 0. Outbox 기록 284 = 발행 284.

| Outbox 지연 (커밋 전 기록 시각 → 발행 기록) | p50 | p95 | max |
|---|---|---|---|
| 개선 전 (행마다 PUBLISHED UPDATE) — 서버 1 / 서버 2 | 594 / 1124 | 1669 / 1908 | 1766 / 2025 |
| 개선 후 (가져간 묶음을 한 번에 PUBLISHED) — 서버 1 / 서버 2 | 54 / 177 | 401 / 334 | 421 / 336 |

측정 중 Outbox 지연이 크게 나와 발행 기록 방식을 묶음 UPDATE 로 바꿨다 (`outbox.service.ts dispatchBatch`). 바꾼 뒤 단위·E2E 를 다시 실행해 통과를 확인했다.
동시 확정 p50 420ms 는 같은 PC 에서 서버 2대 + MySQL + 측정 클라이언트가 함께 돈 값이다. 참고로 회귀 스크립트를 돌리는 동안 개발 서버(4000)가 기록한 결제 트랜잭션 시간은 56건 기준 p50 116ms · p95 737ms · max 789ms 였다 (회귀 스크립트 자체의 동시 요청 포함).

## 5. 회귀 (개발 DB, 백엔드 4000 · 프론트 3100)

| 스크립트 | 결과 |
|---|---|
| step8-e2e.sh (거래·코인 동시성) | 83 / 0 |
| step8-browser (확정 모달·신고·코인 화면, Idempotency-Key 헤더 포함 실제 브라우저) | 32 / 0 |
| step7-e2e · step7-browser | 55 / 0 · 50 / 0 |
| step9-socket | 51 / 0 |
| step11-e2e | 112 / 0 |
| step12-e2e | 80 / 0 |
| step13-e2e (4001 더미 인스턴스) · step13-fe | 56 / 0 · 34 / 0 |
| auth-e2e | 52 / 0 |
| 로그 점검 | 결제 로그에 본문·잔액·JWT·Idempotency-Key 없음 |

## 6. 개발 DB 적용

- `prisma migrate deploy` 로 `20261224000000_step15_payment_reliability` 적용 (추가만). 회원·지갑 수와 잔액 합계는 적용 전과 같음 (1,003 / 2,798 + 142).
- 회귀 후 점검: 지갑 1,041, 사용 가능 2,903 + 잠금 151 = 3,054 = 초기 지급 3,123 − 탈퇴 소멸 69. 음수·불일치 0건. Outbox 145건 모두 PUBLISHED.

## 7. 검증하지 못한 것

- 실제 운영 환경(여러 호스트, 네트워크 지연, 운영 DB 규모)에서의 성능 — 로컬 PC 측정만 있다.
- 운영자 분쟁 처리 흐름 — 정책 미확정으로 구현하지 않았다.
- Outbox `FAILED` 까지 가는 경로(10회 연속 발행 실패)는 단위 수준 코드 검토만 했고 E2E 로 재현하지 않았다.
- 프론트 "결과 확인 중" 흐름은 코드·빌드·타입 검사로만 확인했다. 브라우저에서 네트워크를 끊어 재현하지 않았다.
