# 거래 상태와 코인 상태 (STEP 15)

## 1. 예약 상태 전환

```
            거절(제공자)                          취소(신청자, 코인 변화 없음)
PENDING ──────────────▶ REJECTED      PENDING/ACCEPTED ──────────────────────▶ CANCELLED
   │ 수락(제공자)
   ▼
ACCEPTED ── 확정(신청자, 시작 전) ──▶ CONFIRMED ── 취소(양측, 시작 전, 전액 반환) ──▶ CANCELLED
                                       │
                                       │ (시작 시각 지남 = 화면에서 "진행 중", DB 는 CONFIRMED)
                                       ├── 한쪽 완료 확인 ──▶ CONFIRMED (+ 내 완료 시각)
                                       ├── 양측 완료 확인 ──▶ COMPLETED (정산)
                                       └── 문제 신고 ───────▶ DISPUTED (코인 잠금 보류, 해결 API 미정)
```

- `IN_PROGRESS` 는 DB 에 저장하지 않는다. 시작 시각이 지난 CONFIRMED 를 화면에서 진행 중으로 표시한다.
- 모든 전환은 `WHERE status = 이전 상태` 조건부 UPDATE 로 한 번만 성공한다.

## 2. 상태별 코인

| 예약 상태 | CoinLock | 신청자 지갑 | 제공자 지갑 | Settlement |
|---|---|---|---|---|
| PENDING · ACCEPTED · REJECTED | 없음 | 변화 없음 | 변화 없음 | 없음 |
| CONFIRMED | LOCKED (N) | 사용 가능 −N, 잠금 +N | 변화 없음 | 없음 |
| CANCELLED (확정 후 취소) | RELEASED | 잠금 −N, 사용 가능 +N | 변화 없음 | 없음 |
| CANCELLED (확정 전 취소) | 없음 | 변화 없음 | 변화 없음 | 없음 |
| COMPLETED | SETTLED | 잠금 −N | 사용 가능 +N | 1건 |
| DISPUTED | LOCKED (N) | 잠금 유지 | 변화 없음 | 없음 |

정합성 점검(`reconciliation.service.ts`)이 이 표와 다른 행을 찾는다.

## 3. 동작별 허용 조건과 오류 코드

| 동작 | 허용 | 거절 시 |
|---|---|---|
| 확정 | 신청자 · ACCEPTED · 시작 전 · 잔액 충분 | 제공자 FORBIDDEN, 제3자 TRADE_NOT_FOUND, 이미 확정/완료/분쟁 COIN_ALREADY_LOCKED, 그 외 상태·시작 후 INVALID_TRADE_STATUS, 잔액 부족 INSUFFICIENT_BALANCE |
| 완료 확인 | 당사자 · CONFIRMED · 시작 후 | 분쟁·시작 전 INVALID_TRADE_STATUS, 취소됨 ALREADY_REFUNDED. 이미 COMPLETED 이거나 본인이 이미 확인했으면 200 + 변화 없음 (멱등) |
| 취소 | PENDING·ACCEPTED: 신청자 / CONFIRMED: 양측 · 시작 전 | 제공자의 확정 전 취소 FORBIDDEN, 이미 반환 ALREADY_REFUNDED, 정산됨 ALREADY_SETTLED, 시작 후·이미 취소(반환 없던 건) INVALID_TRADE_STATUS |
| 문제 신고 | 당사자 · CONFIRMED · 시작 후 · 본인 미확인 | 정산됨 ALREADY_SETTLED, 그 외 INVALID_TRADE_STATUS, 본인 완료 확인 후 409 |

## 4. 경쟁 상황 결과 (E2E 로 확인)

| 경쟁 | 결과 |
|---|---|
| 같은 거래 확정 100건 | 1건 성공, 나머지 409 |
| 잔액 3 TC 로 2 TC 거래 2건 동시 확정 | 1건 성공, 1건 INSUFFICIENT_BALANCE |
| 정산 100건 (양측 50건씩) | 정산 1회 |
| 양측 동시 완료 확인 | 둘 다 200, 정산 1회 |
| 같은 당사자의 완료 vs 문제 신고 | 하나만 반영 (COMPLETED+SETTLED 또는 DISPUTED+LOCKED) |
| 신청자·제공자 동시 취소 20건 | 반환 1회 |

취소와 정산은 정책상 시간대가 겹치지 않는다 (취소는 시작 전, 정산은 시작 후).
