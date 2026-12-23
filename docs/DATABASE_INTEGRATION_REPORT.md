# DATABASE_INTEGRATION_REPORT — 데이터베이스 연동 보고

작성: 2026-12-23 (STEP 12)

**대상**
- MySQL 8: 컨테이너 `timemate-mysql`, 호스트 포트 3308, DB `timemate`
- Redis 7: 컨테이너 `timemate-redis`, 호스트 포트 6380
- Prisma 6.4.1

**원칙**
- DB 초기화, `prisma migrate reset`, `db push`, Docker Volume 삭제, 데이터 삭제는 **하지 않았다**.
- 이번 STEP에서 **스키마를 바꾸지 않았다.**
- 아래 수치는 모두 읽기 전용 SELECT로 확인했다.

## 1. 환경 점검 결과 (실측)

| 항목 | 결과 |
|---|---|
| `docker ps` | timemate-mysql, timemate-redis 모두 healthy |
| Redis `PING` | PONG |
| `GET /api/health` | `{"status":"ok","mysql":"up","redis":"up"}` |
| `npx prisma validate` | 스키마 유효 |
| `npx prisma migrate status` | 마이그레이션 7개, "Database schema is up to date!" |
| MySQL 시간대 | `@@global.time_zone = SYSTEM`(컨테이너 `TZ=Asia/Seoul`, `NOW()`가 KST로 나옴). Prisma가 넣는 `createdAt`은 UTC로 저장됨을 확인했다 (`MAX(memberCreatedAt)` ≈ `UTC_TIMESTAMP()`) |

## 2. 마이그레이션

| 마이그레이션 | 내용 |
|---|---|
| `20261217144724_init_auth` | member, auth_account, member_category, member_skill |
| `20261217151417_add_talent_booking` | talent, talent_availability, talent_blocked_date, booking, booking_status_history |
| `20261217154623_add_time_coin` | 거래 시각 컬럼, wallet, coin_ledger, coin_lock, settlement, trade_dispute, **CHECK 제약 4개** |
| `20261217163700_add_chat` | chat_room, chat_participant, chat_message |
| `20261218140603_add_community` | post, post_image, tag, post_tag, comment, 좋아요·북마크, 신고, 모임, 챌린지 |
| `20261220080317_step10_mypage` | LedgerType `WITHDRAWAL_FORFEIT`, member_preference, personal_schedule, talent_bookmark 등 |
| `20261220133622_step11_notification` | notification |

**주의**: CHECK 제약 4개는 `schema.prisma`에는 없고 마이그레이션 SQL에만 있다.
- 사용 가능 잔액 ≥ 0
- 잠금 잔액 ≥ 0
- 잠금 금액 > 0
- 정산 금액 > 0

그래서 `prisma db push`를 쓰거나 마이그레이션을 다시 생성하면 이 제약이 사라질 수 있다. 앞으로도 스키마 반영은 **`prisma migrate deploy`만** 사용한다.

## 3. 모델 요약 (도메인별)

| 도메인 | 모델 (테이블) | 핵심 제약 |
|---|---|---|
| 회원·인증 | Member(`tbl_member`), AuthAccount, MemberCategory, MemberSkill, MemberPreference | 이메일·닉네임 unique, `(memberId, provider)` unique. `AuthProvider`는 LOCAL만 |
| 재능 | Talent, TalentAvailability, TalentBlockedDate, TalentBookmark | 삭제는 status INACTIVE(soft), `(talentId, date)`·`(memberId, talentId)` unique |
| 예약·거래 | Booking, BookingStatusHistory, TradeDispute | 신청 시점 조건(제목, 시간, 코인)을 스냅샷으로 저장. Member·Talent FK는 Restrict. 분쟁은 거래당 1건 |
| Time Coin | Wallet, CoinLedger, CoinLock, Settlement | 지갑은 회원당 1개, 원장 `idempotencyKey` unique, 잠금·정산은 거래당 1건(bookingId unique), CHECK 제약 |
| 채팅 | ChatRoom, ChatParticipant, ChatMessage | 방은 예약당 1개, `(senderId, clientMessageId)` unique(중복 전송 방지), `systemEventId` unique |
| 커뮤니티 | Post, PostImage, Tag, PostTag, Comment, PostLike, CommentLike, Bookmark, CommunityReport | 좋아요·북마크 `(대상, 회원)` unique, 신고 `(신고자, 대상)` unique, 글 soft delete, 대댓글은 `parentId` 1단계 |
| 모임·챌린지 | StudyGroup, StudyGroupMember, Challenge, ChallengeParticipant, ChallengeCheckIn | 참여 `(그룹/챌린지, 회원)` unique, 인증 `(참여, 날짜)` unique(하루 1회) |
| 캘린더 | PersonalSchedule | 예약·모임·챌린지 일정은 원래 테이블에서 조회 (중복 저장 안 함) |
| 알림 | Notification | `(recipientId, eventKey)` unique (중복 알림 방지), soft delete |

## 4. 요청 흐름 설명 (학습용) — 예: 거래 확정

```
[브라우저] 거래 상세 "거래 확정" 버튼
   │  bookingApi.confirm(id)                       frontend/src/lib/api/bookings.ts
   │  apiFetch("/bookings/12/confirm", POST)       frontend/src/lib/api/client.ts  (쿠키 자동 포함)
   ▼
[Controller] BookingController.confirm             backend/src/controller/booking/booking.controller.ts
   - @UseGuards(JwtAuthGuard): 쿠키의 Access Token 검증, 실패하면 401
   - @CurrentMember(): 토큰에서 회원 id를 꺼냄 (본문의 memberId는 받지 않음, 보내면 400)
   - @Param('id', ParseIntPipe): 숫자가 아니면 400
   ▼
[Service] TradeService.confirm                     backend/src/service/booking/trade.service.ts
   - 트랜잭션 시작 (READ COMMITTED, 10초, 교착 상태면 1회 재시도)
   - 예약 행 잠금(SELECT … FOR UPDATE) → 참여자 아니면 404, 신청자 아니면 403
   - 상태 확인: ACCEPTED만 확정 가능, 이미 CONFIRMED이면 그대로 응답(멱등)
   - 금액 = 예약 생성 때 서버가 계산해 저장한 requiredTimeCoin (클라이언트 값은 쓰지 않음)
   ▼
[WalletService] 지갑 행 잠금 → 잔액 부족이면 409("사용 가능한 Time Coin 이 부족해요. (필요 n TC / 사용 가능 m TC)")
   - Wallet: availableBalance −n, lockedBalance +n   (CHECK ≥ 0)
   - CoinLock 생성 (bookingId unique → 이중 잠금 불가)
   - CoinLedger 기록 (idempotencyKey "lock:12" unique)
   ▼
[Prisma] 위 작업이 한 트랜잭션으로 커밋됨 → 하나라도 실패하면 모두 취소
   ▼
[Controller] { success: true, message, data } 반환 → 프론트는 서버가 준 잔액을 다시 조회해 표시
```

| 계층 | 역할 | TIMEMATE 예 |
|---|---|---|
| Module | 관련 Controller, Service, Repository를 묶고 의존성을 주입한다 | `module/booking/booking.module.ts` |
| Controller | URL과 HTTP 메서드를 받아 인증, 입력 변환, 응답 형식을 담당한다. 비즈니스 판단은 하지 않는다 | `BookingController` |
| DTO | 요청 본문과 쿼리의 형식, 길이, 범위를 class-validator로 검사한다. DTO에 없는 필드를 보내면 400이다 | `domain/dto/booking.dto.ts` |
| Service | 권한, 상태 전이, 금액 계산, 트랜잭션 같은 비즈니스 규칙을 처리한다 | `TradeService`, `BookingService` |
| Repository | Prisma 쿼리를 모은다 (행 잠금, 집계 SQL 등) | `repository/booking/booking.repository.ts` |
| Prisma 모델 | 테이블 구조, 관계, 제약을 정의한다 | `prisma/schema.prisma` |

## 5. 트랜잭션·동시성

| 위치 | 방식 |
|---|---|
| 예약·거래 (`booking.repository.ts`, `trade.service.ts`) | READ COMMITTED, timeout 10초. 신청 생성은 관련 회원 행을 id 순서로 `FOR UPDATE`(같은 시간 중복 신청 방지). 확정·완료·취소는 예약 행 → 지갑 행 순서로 잠근다. P2034(교착 상태)면 1회 재시도한다 |
| 지갑 (`wallet.service.ts`) | 회원 id 순서로 지갑을 잠근다 |
| 모임 정원 (`group.repository.ts`) | 모임 행에 `FOR UPDATE`를 건 뒤 승인 인원을 센다 (카운터 컬럼 없음) |
| 좋아요 수 (`reaction.repository.ts`) | 좋아요 행 생성·삭제와 같은 트랜잭션에서 `likeCount ± 1`을 하고, `> 0` 가드를 둔다. **STEP 12**: 동시 요청 시 교착 상태면 재시도하고 UNIQUE 위반이면 멱등 처리 |
| raw SQL | 모두 tagged template(`$queryRaw\`…\``, `Prisma.sql`)이다. `$queryRawUnsafe`나 `Prisma.raw`는 쓰지 않는다 → SQL Injection 위험 없음 |

## 6. 데이터 정합성 점검 (2026-12-23, 읽기 전용 SQL, 실측)

| 점검 | 결과 |
|---|---|
| 지갑 수 / 회원 수 | 810 / 810 (점검 당시). 지갑이 없는 회원 **0** |
| 지갑 잔액(사용 가능·잠금) ≠ 원장 합계 | **0건** |
| 지갑 잔액 ≠ 마지막 원장의 "변동 후 잔액" | **0건** |
| totalEarned ≠ SETTLE_EARN 합 / totalSpent ≠ SETTLE_SPEND 합 | **0건 / 0건** |
| 잠금 잔액 ≠ LOCKED 상태 CoinLock 합 | **0건** |
| 음수 잔액 | **0건** |
| COMPLETED 예약인데 정산 없음 | **0건** |
| 채팅방이 없는 예약 | **0건** |

같은 점검을 `step12-e2e.mjs`의 S9 단계에도 넣었다. 통합 시나리오를 실행한 직후 다시 확인해도 모두 0건이었다.

## 7. Redis 사용 현황

| 키 | 용도 | TTL |
|---|---|---|
| `refresh:{memberId}:{sessionId}`, `refresh-index:{memberId}` | Refresh Token 해시와 세션 목록 | refresh 만료 |
| `blacklist:{jti}`, `revoked-before:{memberId}` | 로그아웃한 Access Token 무효화 | 토큰 잔여 시간 |
| `reset:{hash}`, `reset-member:{id}` | 비밀번호 재설정 토큰 (1회용, GETDEL) | `PASSWORD_RESET_TTL` |
| `rate:login-fail:*`, `rate:pw-confirm:*`, `rate:check:*`, `rate:forgot*` | 로그인 실패 잠금과 요청 횟수 제한 | 60~900초 |
| `rate:chat:send:*`, `rate:community:*` | 채팅 전송, 글·댓글 작성 빈도 제한 | 10~600초 |
| `view:post:*` | 조회수 중복 방지 | 24시간 |
| `cache:community:popular-*`, `cache:statistics:public-summary` | 인기 글·태그, 공개 통계 캐시 | 300 / 600초 |

**Redis 장애 시 동작**
- 인증 경로(로그인, 재발급, 블랙리스트 확인, 채팅 전송)는 **503으로 실패한다** (fail-closed, 안전 우선).
- 커뮤니티 보조 기능과 통계 캐시는 MySQL로 직접 계산해 계속 동작한다 (fail-open).
- `/health`는 `degraded`를 보고한다.

채팅 접속 상태(presence)는 서버 메모리에 있다. 서버를 여러 대로 늘리려면 Socket.IO Redis adapter가 필요하다.

## 8. Seed·테스트 데이터

| 스크립트 | 동작 | 멱등 |
|---|---|---|
| `wallet-backfill` | 지갑이 없는 회원에게 지갑을 만들고 3 TC를 지급한다 | 예 (`grant:initial:{id}` unique) |
| `chat-backfill` | 예약마다 채팅방과 시스템 메시지를 만든다 | 예 |
| `challenge-seed` | `SEED_CREATOR_EMAIL` 회원 이름으로 예시 챌린지 4개를 만든다 (`isSample=true`, 화면에 "예시" 배지) | 예 |

- 세 스크립트 모두 행을 **추가만 하고 삭제하지 않는다.** `prisma/seed.ts`는 없다.
- 테스트 스크립트가 만든 회원(`s12a…@timemate.kr` 등)은 로컬 개발 DB에만 있다. 지시에 따라 **삭제하지 않았다.**
- 운영 DB에는 테스트 스크립트를 실행하지 않는다.
- seed와 실제 데이터를 구분하는 플래그는 `Challenge.isSample` 하나뿐이다. 운영 데이터 이관 시 테스트 계정을 걸러 내는 기준(이메일 패턴 등)을 정해야 한다.

## 9. 날짜·시간 처리

**백엔드**
- `DATETIME(3)` 컬럼은 UTC로 저장한다.
- 응답은 `toKstIso`로 `+09:00` 문자열을 만든다 (`common/util/kst-time.util.ts`).
- 날짜 전용 컬럼(`@db.Date`)은 KST 날짜를 그대로 저장한다.

**프론트엔드**
- 캘린더, 채팅, 예약 화면은 KST 고정 유틸을 쓴다.
- `lib/format.ts`의 `formatDate`/`formatTime` 등 일부는 **브라우저 시간대**를 쓴다. 해외 시간대 브라우저에서는 날짜가 어긋날 수 있다. 한국 사용자 기준으로는 문제가 없으며, 통일은 다음 단계 과제로 남긴다 (`CORE_FEATURE_NEXT_PLAN.md`).

## 10. 스키마 변경이 필요한 기능 (승인 전 — 이번 STEP에서는 변경하지 않음)

| 기능 | 필요 변경 | 영향 범위 |
|---|---|---|
| 소셜 로그인 (STEP 13) | `AuthProvider` enum에 KAKAO, GOOGLE, NAVER 추가. `(memberProvider, memberProviderId)` unique 추가 | enum 확장이라 기존 데이터 영향 없음. 비밀번호가 없는 계정 처리 로직 필요 |
| 분쟁 해결 | TradeDispute에 해결 결과, 처리자, 메모 추가. LedgerType에 조정 유형 추가 | 컬럼 추가(nullable)라 기존 행 영향 없음 |
| 팔로우 | Follow 테이블 신규 (`followerId, followingId` unique) | 신규 테이블 |
| 일정 변경 제안 | 제안 테이블 신규 (예약, 제안자, 새 시각, 상태) | 신규 테이블. 예약 상태 전이 규칙 추가 |
| 대댓글 | **불필요** (`Comment.parentId`가 이미 있음) | – |
