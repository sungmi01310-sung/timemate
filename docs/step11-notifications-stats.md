# STEP 11 알림 센터 · 실시간 알림 · 성장 통계 — 구현 정리와 학습 노트

> 범위: 서비스 내부 알림(헤더 드롭다운·알림 센터), Socket.IO 실시간 전달, 예약 리마인더, 수신 설정, 개인 성장 통계·히트맵·배지, 메인 공개 통계.
> 이메일·SMS·카카오톡·브라우저 푸시는 기존 발송 시스템이 없어 연동하지 않았다. AWS 배포는 하지 않았다.

## 1. 구조 한눈에

```
backend/src
├─ config/notification.constants.ts   수신 설정 키 6개, 분류 → 설정 키, 리마인더 간격
├─ config/statistics.constants.ts     기간·묶음, 배지 6개 정의, 공개 통계 캐시
├─ domain/dto|response/notification.* , statistics.*
├─ service/notification/
│   ├─ notification.service.ts        저장·조회·읽음·삭제·수신 설정 (원본 = MySQL)
│   ├─ notification.events.ts         저장 후 발행 (Node EventEmitter)
│   ├─ notification-triggers.service.ts  거래·채팅·커뮤니티·보안 → 알림
│   └─ notification.scheduler.ts      @Cron: 리마인더 · 유실 복구 · 챌린지
├─ gateway/notification/notification.gateway.ts   user:{memberId} 방으로 전달만
├─ service/statistics/statistics.service.ts       개인·공개 통계 집계
└─ controller/notification|statistics/*

frontend/src
├─ lib/api/notifications.ts · statistics.ts
├─ store/notificationStore.ts         서버 기반 (localStorage mock 삭제)
├─ components/notification/           NotificationConnection · NotificationBell · NotificationCenter
├─ components/stats/                  StatsPage · MirrorBarChart · ActivityHeatmap
└─ components/home/PublicStats.tsx
```

## 2. 데이터 모델 (추가 전용 마이그레이션)

`20261220133622_step11_notification` — `tbl_notification` 생성 + FK 2개뿐. 기존 테이블·데이터는 건드리지 않았다.

| 컬럼 | 의미 |
|---|---|
| recipientId / actorId | 받는 사람 / 일으킨 사람(없으면 시스템). actor 는 탈퇴 시 SET NULL |
| category | BOOKING · COIN · CHAT · COMMUNITY · CHALLENGE · SYSTEM (필터) |
| type | 세부 종류 (아이콘·문구) |
| linkUrl | 서비스 내부 경로만. 프론트도 `/` 로 시작하지 않으면 무시 |
| eventKey | 같은 사건 식별자. **UNIQUE(recipientId, eventKey)** |
| readAt / deletedAt | 읽음 / 숨김. 삭제해도 행은 남겨 같은 사건 알림이 다시 생기지 않게 함 |

알림 설정은 새 테이블 없이 STEP 10 `MemberPreference.notificationPreferences` JSON 을 확장했다.

## 3. 알림은 "이미 일어난 일"에서만 만든다

거래·정산 로직을 복제하지 않는다. 기존 서비스가 **트랜잭션 커밋 후** 발행하는 이벤트를 받아, DB 에 저장된 사실을 다시 읽어 알림을 만든다.

```
TradeService.confirm() ──commit──▶ TradeEvents.emit('trade.confirmed')
                                       │
NotificationTriggers.syncBooking(id) ◀─┘  예약의 최근 상태 이력(BookingStatusHistory)을 읽음
  └ 이력 1행 → 받는 사람별 알림 (eventKey = history:{이력 id})
```

- 같은 이벤트를 여러 번 처리해도(재시도·스케줄러 복구) UNIQUE 키 때문에 1건. 이미 있으면 P2002 를 조용히 무시.
- 알림 생성이 실패해도 예외를 호출한 쪽으로 던지지 않는다 → 완료된 거래가 취소·재정산되지 않는다.
- 두 번째 완료 확인과 정산은 같은 트랜잭션이므로 상대에게는 "정산 완료" 1건만 보낸다.

### 자기 알림 금지

`actorId === recipientId` 이면 만들지 않는다. 예외는 **챌린지 목표 달성**(승인안 #4, `allowSelf`).

### 채팅 알림을 줄이는 키

`chat:{roomId}:after:{상대가 마지막으로 읽은 메시지 id}` → 상대가 읽기 전까지 연속 메시지는 알림 1건. 그 방을 보고 있는 소켓이 있으면 만들지 않는다.

## 4. 실시간 전달과 누락 복구

- 연결은 채팅과 같은 소켓 하나. 서버는 `user:{memberId}` 방에만 `notification:new` · `read` · `read-all` · `deleted` · `unread-count` 를 보낸다.
- 방 이름은 토큰의 memberId 로만 만들어지므로 다른 회원 알림을 받을 수 없다. 클라이언트가 보내는 알림 이벤트는 받지 않는다(위조 불가).
- 재연결(`connect`) 때마다 REST 로 읽지 않은 수·목록을 다시 맞춘다. 서버도 5분마다 최근 24시간 거래 이력을 다시 훑는다.

## 5. 스케줄러 (`@nestjs/schedule`, 승인안 #1)

| 주기 | 작업 | 규칙 |
|---|---|---|
| 매분 | 예약 리마인더 | **CONFIRMED** 만. 남은 시간 ≤1h → 1시간 전, ≤24h → 24시간 전. 그 시점 이후에 확정된 거래는 해당 리마인더 생략 |
| 5분 | 거래 알림 유실 복구 | 최근 24시간 상태 이력 재처리 |
| 10분 | 챌린지 | 시작일 09시 이후 시작 알림, 종료 다음 날 결과 알림, 20시 이후 오늘 미인증 리마인더 |

중복 방지는 Redis 락이 아니라 MySQL UNIQUE 가 맡는다 → 서버를 여러 대 띄워도 알림은 1건.

## 6. 수신 설정

| 키 | 항목 | 비고 |
|---|---|---|
| booking · coin | 재능·예약 / Time Coin | STEP 10 의 `trade` 값을 기본값으로 이어받음 |
| chat · community · challenge | 채팅 / 커뮤니티 / 챌린지 | |
| reminder | 예약 리마인더 | 분류는 BOOKING 이지만 이 키를 따른다 |
| (security) | 계정 보안 | 끌 수 없음 — 응답에 항상 true, PATCH 에 보내면 400 |

`GET/PATCH /api/members/me/notification-preferences` 와 계정 설정 화면(`PATCH /members/me/settings`)은 같은 JSON 을 읽고 쓴다. 보낸 항목만 바뀐다.

## 7. 통계 — 집계는 서버에서, 숫자만 화면으로

| API | 내용 |
|---|---|
| `/statistics/me/summary` | 기간 합계 + 연속 활동 + 배지 |
| `/statistics/me/trades` | 나눈·배운 시간 (정산 완료 거래만) |
| `/statistics/me/wallet` | 정산 적립·사용 (LOCK·REFUND·초기 지급 제외) |
| `/statistics/me/categories` | 분야별 시간 |
| `/statistics/me/community` | 글·댓글·받은 좋아요(본인 제외)·모임·챌린지 |
| `/statistics/me/activity` | 최근 53주 히트맵 (거래 완료·인증·글·댓글. 로그인은 세지 않음) |
| `/statistics/public/summary` | 활동 회원·교환 시간·완료 교환·공개 재능 — Redis 10분 캐시, 장애 시 MySQL 직접 |

- 기간: 7d·30d(일) / 90d(주, 월요일 시작) / year(월) / all(가입일부터) / custom(최대 366일, 길이에 따라 일·주·월).
- KST 날짜: DB 는 UTC → `DATE(DATE_ADD(col, INTERVAL 9 HOUR))` 로 묶는다(히트맵 쿼리).
- 값이 없으면 실제 0 을 준다. 화면은 차트 대신 빈 상태 문구를 보여 준다 — 가상의 수치를 만들지 않는다.
- 배지 6개(첫 교환·나눔 10시간·교환 50시간·첫 스터디·첫 챌린지 완주·7일 연속)는 저장 테이블 없이 매번 계산. **코인 지급 없음**.
- 관리자 통계 API 는 만들지 않았다(관리자 권한 구조가 없음). 회원 ID 파라미터를 받지 않으므로 남의 통계를 볼 길이 없다.

## 8. 차트 (라이브러리 없이 SVG)

- 위·아래 막대 하나의 축: 위 = 나눈 시간/적립, 아래 = 배운 시간/사용 (같은 단위일 때만). 두 축 차트는 쓰지 않는다.
- 색은 기존 CoinFlowChart 와 같은 색약 검증 팔레트(파랑 #257de0 · 주황 #f47230). 범례 + "표로 보기"로 색에만 의존하지 않는다.
- 히트맵은 파랑 한 색상의 밝기 5단계(0 은 회색). 칸마다 title, 활동한 날 표 제공.

## 9. 확인 방법

- Swagger `http://localhost:4000/api-docs` → **Notifications (알림)**, **Statistics (통계)** 태그
- DBeaver: `SELECT recipientId, category, type, eventKey, readAt, deletedAt FROM tbl_notification ORDER BY id DESC;`
  중복 확인: `SELECT recipientId, eventKey, COUNT(*) FROM tbl_notification GROUP BY 1,2 HAVING COUNT(*) > 1;` → 0행이어야 정상

## 10. 이번 단계에서 하지 않은 것

- 이메일·SMS·카카오톡·브라우저 푸시 (발송 시스템 없음)
- 관리자 통계·관리자 알림 발송 (관리자 권한 구조 없음)
- 오래된 알림 자동 정리(보관 기간 정책 미정)
- AWS EC2 배포
