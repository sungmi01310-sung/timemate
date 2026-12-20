# STEP 10 마이페이지 · 대시보드 · 통합 캘린더 — 구현 정리와 학습 노트

학원 계층 구조(controller → service → repository, module, domain/dto·response)를 그대로 쓰고,
**새로 만든 것보다 "기존 데이터를 어떻게 다시 모아 보여 주는가"** 를 위주로 정리한다.
예약·거래·코인·채팅·커뮤니티 로직은 하나도 새로 만들지 않았다 — 마이페이지는 그 결과를 **읽어서** 보여 준다.

## 1. 구조 한눈에

```
backend/src
├─ controller/dashboard   GET /members/me/dashboard, /members/me/activity-summary
├─ controller/calendar    GET /calendar/me, POST·PATCH·DELETE /calendar/me/personal-events
├─ controller/member      PATCH /members/me/profile, PUT·DELETE /members/me/profile-image, GET·PATCH /members/me/settings
├─ controller/auth        PATCH /auth/password, POST /auth/logout-others, GET·POST /auth/withdrawal
├─ controller/talent      PATCH /talents/:id/status, PUT·DELETE /talents/:id/bookmark, GET /talents/bookmarks(/ids)
├─ service/dashboard      집계만 (WalletQueryService·CalendarService 재사용)
├─ service/calendar       예약·모임·챌린지·개인 일정 → CalendarEvent 변환
├─ service/auth/withdrawal.service.ts   탈퇴 정책 (WalletService.forfeitForWithdrawal 재사용)
└─ service/talent/talent-bookmark.service.ts

frontend/src
├─ app/(service)/my/...           layout(사이드바) + 각 페이지 (Nested Layout)
├─ components/my/                 Dashboard · CalendarPage · PersonalEventModal · ProfileEditor · SavedContent · AccountSettings
├─ lib/my/                        realtime(useMyRealtime) · calendarDate · calendarMeta
└─ lib/useRefreshable.ts          화면을 비우지 않고 다시 조회 (실패 시 stale 표시)
```

## 2. Next.js Nested Layout

`app/(service)/my/layout.tsx` 는 사이드바(프로필 + 메뉴)를 한 번만 그리고, 페이지를 바꿔도 다시 그리지 않는다.
`(service)` 그룹의 `AppShell` 이 로그인 확인을 하므로 각 페이지는 권한 검사를 하지 않는다.
단, **메뉴를 숨기는 것은 보안이 아니다** — 실제 차단은 모든 API 의 `JwtAuthGuard` + 토큰 회원 id 로 한다.

직접 로그아웃·탈퇴한 경우엔 `signedOutByUser` 를 켜서 보호 페이지가 로그인 화면 대신 홈으로 보낸다 (세션 만료는 기존대로 로그인 화면).

## 3. 대시보드 — 여러 쿼리 병렬 + 집계

```ts
const [member, wallet, summary, counts, upcoming, trades, activeTradeCount, recent] = await Promise.all([...]);
```
- 서로 의존하지 않는 쿼리는 `Promise.all` 로 동시에 보낸다 (순서대로 await 하면 시간이 합쳐진다).
- 숫자만 필요하면 `count`, 합계는 `aggregate({ _sum })` — 행을 가져와 JS 로 세지 않는다.
- **N+1 문제**: 거래 5건을 가져온 뒤 거래마다 상대 닉네임을 따로 조회하면 1+5번. `include/select` 로 관계를 한 번에 가져온다.
- `select` 는 필요한 컬럼만, `include` 는 관계 전체. 응답에 비밀번호·이메일이 섞이지 않게 상대 회원은 `select: { memberNickname, memberStatus }` 만.
- 캐시 없음(승인안 #4): 잔액·거래 상태는 바로 반영돼야 하고, 회원 1명 기준 count 라 가볍다.

### 실적 계산 규칙 (임의 수치 금지)
| 원장 유형 | 적립 | 사용 |
|---|---|---|
| `SETTLE_EARN` (정산 수입) | ✅ | |
| `SETTLE_SPEND` (정산 지출) | | ✅ |
| `LOCK` · `REFUND` | ✗ (예약금 잠금·반환일 뿐 실적 아님) | ✗ |
| `INITIAL_GRANT` · `WITHDRAWAL_FORFEIT` | ✗ | ✗ |

데이터가 없으면 그래프·통계는 0 그대로 보여 주고, 최근 활동은 "아직 활동 기록이 없어요" 빈 상태로 둔다 — 예쁘게 보이려고 숫자를 만들지 않는다.

## 4. 통합 캘린더 — 기존 데이터를 하나의 모양으로

```ts
interface CalendarEvent { id: 'BOOKING-12'; type: 'TALENT'|'STUDY'|'CHALLENGE'|'PERSONAL'; title; startAt; endAt; allDay; status; tentative; editable; detailUrl; ... }
```
- 새 테이블은 개인 일정(`tbl_personal_schedule`) 하나뿐. 나머지는 예약·모임·챌린지를 **조회해서 변환**한다.
- 예약은 수락 이후만(ACCEPTED 는 `tentative=true` → 점선 "확정 대기"). 모임·챌린지는 시간 정보가 없으므로 **종일 일정**(시작 시각을 지어내지 않음).
- `editable` 은 개인 일정만 true. 캘린더에서 거래를 지우는 API 는 없다 → 캘린더 조작으로 거래가 취소될 수 없다.
- 개인 일정 수정·삭제: `updateMany/deleteMany where { id, memberId }` → 남의 일정이면 0건 → 404. "있는지 먼저 조회 후 권한 확인" 보다 한 쿼리로 안전.

### 날짜 범위 조회와 인덱스
"범위와 겹치는 일정" = `startAt < 범위끝 AND endAt > 범위시작`. `@@index([memberId, startAt])` 가 있어 회원별 범위 조회가 인덱스를 탄다.
한 번에 최대 62일(월간 6주 그리드 + 여유)로 제한해 큰 범위 요청을 막는다.

### UTC 와 Asia/Seoul
- DB 는 UTC, API 는 `+09:00` 문자열(`toKstIso`). 날짜 키(`2026-12-20`)는 **KST 기준**으로 계산한다.
- 브라우저 시간대가 달라도 같은 날짜에 보이도록 프론트 캘린더도 `new Date()` 대신 KST 날짜 문자열로 계산한다(`lib/my/calendarDate.ts`).

## 5. 프로필 · 공개 범위

- `PATCH /members/me/profile` 은 보낸 값으로 **전체 교체**(카테고리 3종·skills 를 트랜잭션에서 지우고 다시 생성).
- 이미지: 매직 바이트로 형식 확인, 5MB, 저장 성공 후 예전 파일 삭제. 응답의 회원 정보로 헤더·사이드바를 즉시 갱신(`setMember`).
- 공개 범위(`tbl_member_preference.profileVisibility`): 재능 화면의 제공자 소개에 적용. 본인은 항상 보임.

## 6. 계정 보안 — 토큰 무효화

| 상황 | Refresh 세션 | Access Token | 소켓 |
|---|---|---|---|
| 로그아웃 | 이 기기 것 삭제 | 이 토큰 jti 블랙리스트 | 이 토큰 소켓만 |
| 비밀번호 변경 · 다른 기기 로그아웃 | **이 기기 것만 남기고** 삭제 | `revoked-before:{id}` = 지금(ms) → 이전 발급 토큰 전부 401 | 그 회원 소켓 전부 끊고, 이 기기는 refresh 후 재연결 |
| 회원 탈퇴 | 전부 삭제 | 위와 같음 | 전부 끊음(재연결 안 함) |

- 발급 시각은 초 단위 `iat` 만으로는 같은 초에 발급된 옛 토큰을 못 거른다 → Access Token 에 `iatMs`(밀리초) 를 넣었다.
- 이 기기의 Refresh 를 교체하지 않는 이유: 끊긴 소켓이 HTTP 응답보다 먼저 refresh 하면 **옛 Refresh 로 요청 → 재사용 감지 → 이 기기까지 로그아웃**. 실제 브라우저 테스트에서 발견해 고쳤다.
- 비밀번호 확인 실패는 401 이 아니라 **400** — 401 은 프론트가 "세션 만료"로 보고 refresh·로그아웃 흐름을 타기 때문. 실패 횟수는 Redis 로 제한(5회/15분).

## 7. 회원 탈퇴 (승인 정책)

```
트랜잭션 {
  지갑 행 잠금 (확정·정산과 동시에 실행되지 않게)
  막는 조건 재확인: 끝나지 않은 거래(PENDING·ACCEPTED·CONFIRMED·IN_PROGRESS·DISPUTED) / 잠긴 코인 / 운영 중인 모임(모임장)
  남은 사용 가능 코인 → 0, 원장 WITHDRAWAL_FORFEIT 기록
  회원 행은 남기고 status=WITHDRAWN + 비식별화 (이메일 withdrawn-{id}-…@withdrawn.invalid, 닉네임 탈퇴회원{id}, 사진·소개·지역 null)
  로그인 수단·관심사·개인 설정·개인 일정·북마크 삭제 / 재능 비공개 / 모임·챌린지 참여 나감
}
커밋 후: Refresh 전부 삭제 + revoked-before + 소켓 끊기 + 프로필 파일 삭제 + 쿠키 삭제
```
- 거래·정산·원장·채팅은 상대방의 기록이라 **지우지 않는다** — 화면에는 `displayNickname()` 으로 "탈퇴한 회원".
- 게시글은 기존 "활동 중 작성자만 공개" 규칙으로 자동으로 숨겨진다.
- 운영 중인 모임 차단은 승인안에 없던 추가 결정 — 모임장이 사라지면 참여자가 승인·종료를 할 수 없기 때문.

## 8. 실시간 갱신과 재연결

새 이벤트를 만들지 않고 기존 `trade:updated` · `wallet:updated` · `group:updated` · `challenge:updated` 를 구독한다 ([socket-events.md](socket-events.md)).
- 이벤트에는 id 만 있다 → 화면은 REST 로 다시 조회(400ms 디바운스). 이벤트 내용으로 숫자를 직접 고치지 않는다(원본은 항상 서버).
- 재연결(`connect`) 시 1회 재조회 → 끊긴 동안 놓친 변경을 복구. 다시 조회가 실패하면 이전 화면을 유지하고 "최신 정보를 불러오지 못했어요" 표시.

## 9. 저장한 콘텐츠 — localStorage → 서버

관심(하트) 재능은 STEP 9 까지 브라우저 localStorage 였다. 이제 `tbl_talent_bookmark (UNIQUE memberId+talentId)` 가 원본.
- 화면은 먼저 하트를 바꾸고(Optimistic), 서버 실패 시 되돌린 뒤 오류 토스트 — 성공 문구는 서버 성공 후에만.
- 목록은 **지금 공개 중인 재능만**. 비공개가 되면 목록에서 빠지고, 다시 공개되면 저장 기록 그대로 보인다.

## 10. Swagger · DBeaver 로 확인하기

- Swagger: `http://localhost:4000/api-docs` → 로그인(`POST /api/auth/login`) 후 쿠키로 `GET /api/members/me/dashboard` 등 실행.
- DBeaver (localhost:3308 / timemate):
  ```sql
  SELECT * FROM tbl_personal_schedule WHERE memberId = ? ORDER BY startAt;
  SELECT * FROM tbl_member_preference WHERE memberId = ?;
  SELECT * FROM tbl_talent_bookmark WHERE memberId = ?;
  -- 탈퇴 확인: 행은 남고 비식별화
  SELECT id, memberStatus, memberEmail, memberNickname FROM tbl_member WHERE memberStatus = 'WITHDRAWN';
  -- 코인 총량 = 초기 지급 + 탈퇴 소멸 (그 외 생성·소멸 없음)
  SELECT (SELECT SUM(availableBalance+lockedBalance) FROM tbl_wallet) AS wallets,
         (SELECT SUM(availableDelta) FROM tbl_coin_ledger WHERE type IN ('INITIAL_GRANT','WITHDRAWAL_FORFEIT')) AS expected;
  ```
- Redis (6380): `GET revoked-before:{memberId}`, `SMEMBERS refresh-index:{memberId}`

## 11. 이번 단계에서 하지 않은 것

- 알림 센터·실제 알림 발송(설정만 저장) — STEP 11
- 이메일 변경(본인 인증 필요), 전체 서비스 통계, AWS EC2 배포
- 탈퇴 철회·유예 기간, 관리자 탈퇴 처리
