# API_INTEGRATION_STATUS — API 연동 현황

- 최초 작성: 2026-12-23 (디자인 리뉴얼 STEP 11)
- 갱신: 2026-12-23 (**STEP 12 전체 API·DB 연동**, STEP 13 소셜 로그인 행 추가 — 자세한 내용은 docs/AUTH_ARCHITECTURE.md)

조사 방법
1. 백엔드 컨트롤러의 데코레이터와 프론트 `frontend/src/lib/api/*.ts`, `lib/community/*.ts`의 호출을 하나씩 대조했다. 경로는 grep으로 확인했다.
2. 실행 중인 서버(포트 4000, MySQL 3308, Redis 6380)를 대상으로 API 시나리오를 실제로 돌렸다.

실행 결과는 `INTEGRATION_TEST_REPORT.md`에 있다. 비밀값(API Key, Secret, 비밀번호)은 이 문서에 적지 않고, 환경변수는 **이름만** 적는다.

## 0. 공통 구조

| 항목 | 내용 |
|---|---|
| 전역 prefix | `/api` (`backend/src/main.ts`). 업로드 이미지는 prefix 밖의 `/uploads/*` |
| Swagger | `/api-docs` (JSON은 `/api-docs-json`). 버전 `0.12.0`, 16개 그룹, 99개 path, 123개 operation. 모든 컨트롤러에 `@ApiTags`와 `@ApiOperation`이 있다 |
| 인증 | Access·Refresh 토큰을 **HttpOnly 쿠키**로 보낸다. Swagger 테스트용으로 `Authorization: Bearer`도 받는다. 토큰을 URL이나 localStorage에 두지 않는다 |
| 성공 응답 | `{ success, message, data }` |
| 실패 응답 | NestJS 기본 형식 `{ statusCode, message, error }`. 500 응답은 `"Internal server error"`만 담고 스택과 SQL은 담지 않는다 (실측) |
| 입력 검증 | 전역 `ValidationPipe(whitelist, forbidNonWhitelisted, transform)`. DTO에 없는 필드(`memberId`, `providerId`, `requiredTimeCoin` 등)를 보내면 **400**을 낸다 |
| 사용자 식별 | 모든 보호 API는 JWT의 회원 id(`@CurrentMember()`)만 쓴다. 지갑처럼 경로에 회원 id를 받지 않는 API는 다른 사람 데이터를 조회할 길이 구조적으로 없다 |
| CORS·CSRF | `WEB_ORIGIN`만 허용한다. 다른 Origin에서 오는 상태 변경 요청은 `originCheck` 미들웨어가 403으로 막는다 (실측) |
| 프론트 공통 client | `frontend/src/lib/api/client.ts` `apiFetch` (아래 1장) |

## 1. 공통 API client (`lib/api/client.ts`) — STEP 12 정리

| 기능 | 동작 |
|---|---|
| Base URL | `NEXT_PUBLIC_API_URL` (기본값 `http://localhost:4000/api`) |
| 쿠키 | 모든 요청에 `credentials: "include"`를 붙인다. 프론트는 쿠키를 JavaScript로 읽지 않는다 |
| Content-Type | 기본은 JSON. `FormData`(파일 업로드)이면 브라우저가 boundary를 직접 넣도록 비워 둔다 |
| 401 처리 | `/auth/refresh`를 **한 번만** 공유 호출(single-flight)한 뒤 원래 요청을 1회 재시도한다 |
| refresh 결과 3종 (**STEP 12**) | `ok`이면 재시도한다. `expired`(서버가 거절)이면 세션 만료로 보고 로그인 상태를 정리한다. `unreachable`(네트워크 오류, 5xx, 429)이면 **로그아웃시키지 않고** 연결 오류로 알린다 |
| 오류 메시지 (**STEP 12**) | 5xx는 서버 메시지를 쓰지 않고 "일시적인 서버 오류…"를 보여 준다. NestJS 기본 영어 문구("Forbidden resource" 등)는 상태 코드별 한국어 안내로 바꾼다. 서버가 준 한국어 안내(예: 코인 부족)는 그대로 보여 준다 |
| 네트워크 실패 | `ApiError(0, "서버에 연결할 수 없습니다…")` |
| 로그인 상태 (**STEP 12**) | `authStore`에 `unavailable` 상태를 추가했다. 서버에 닿지 못하면 보호 페이지가 로그인 화면으로 이동하지 않고 "서버에 연결할 수 없어요 + 다시 시도"를 보여 준다. 연결이 돌아오면 로그인이 그대로 유지된다 (브라우저로 확인) |
| Mock | `NEXT_PUBLIC_USE_MOCK` 기본값은 `false`다. 서비스 화면은 이 값과 관계없이 항상 실제 API를 쓴다. 이 값은 `/design-system` 쇼케이스의 MOCK 배지에만 쓰인다 |

## 2. API 연동 상태 표

**상태**는 다음 다섯 가지 중 하나다.
- 완료: 실제 연동
- 일부: 일부만 연동
- 미호출: 백엔드에만 있음
- 미구현: 양쪽 모두 없음
- 범위 제외

**테스트** 칸은 실행한 스크립트 이름이다. 결과는 `INTEGRATION_TEST_REPORT.md`에 있다.
- `auth`: auth-e2e
- `s6`~`s11`: STEP 6~11 API 시나리오
- `s12`: STEP 12 A·B 통합 시나리오
- `B`: 브라우저 회귀

**줄임말**: C = `backend/src/controller/`, S = `backend/src/service/`

### 2-1. 회원·인증

| 기능 | 프론트 파일 | Method | Endpoint | Controller | Service | Prisma 모델 | 상태 | 수정 필요 | 테스트 |
|---|---|---|---|---|---|---|---|---|---|
| 회원가입 | `lib/api/auth.ts` register | POST | /auth/register | C/auth/auth.controller `register` | S/auth/auth.service `register` | Member, AuthAccount, MemberCategory, MemberSkill, Wallet(초기 3 TC) | 완료 | – | auth, s12 |
| 이메일·닉네임 중복 확인 | auth.ts checkEmail/checkNickname | GET | /auth/check-email, /auth/check-nickname | 〃 | 〃 | Member | 완료 | – | auth |
| 로그인 | auth.ts login | POST | /auth/login | 〃 `login` (LocalAuthGuard) | 〃 | Member, AuthAccount (+Redis 실패 횟수) | 완료 | – | auth, s12 |
| 토큰 재발급 | client.ts refreshSession | POST | /auth/refresh | 〃 `refresh` | 〃 | Redis `refresh:*` | 완료 | STEP 12에서 네트워크 오류 구분 | auth, s12 |
| 내 정보·새로고침 복원 | auth.ts me, store/authStore | GET | /auth/me | 〃 `me` | 〃 | Member | 완료 | STEP 12에서 `unavailable` 상태 추가 | auth, s12, B |
| 로그아웃 / 다른 기기 로그아웃 | auth.ts logout/logoutOthers | POST | /auth/logout, /auth/logout-others | 〃 | 〃 | Redis (blacklist, refresh) | 완료 | – | auth, s12 |
| 비밀번호 변경 | auth.ts changePassword | PATCH | /auth/password | 〃 | 〃 | AuthAccount | 완료 | – | auth |
| 비밀번호 찾기·재설정 | auth.ts forgot/verify/reset | POST/GET/POST | /auth/forgot-password, /auth/reset-password/verify, /auth/reset-password | 〃 | 〃 | AuthAccount, Redis `reset:*` | **일부** | 메일을 보내지 않는다 (개발 환경에서만 서버 로그에 링크 출력). SMTP 필요 | auth |
| 회원 탈퇴 | auth.ts withdrawalPreview/withdraw | GET/POST | /auth/withdrawal | 〃 | S/auth/withdrawal.service | Member, Wallet, CoinLedger(WITHDRAWAL_FORFEIT) 등 | 완료 | – | s10 |
| 기본정보·프로필·이미지·설정·온보딩 | auth.ts memberApi | PATCH/PUT/DELETE/GET | /members/me, /me/profile, /me/profile-image, /me/settings, /me/onboarding | C/member/member.controller | S/member/member.service | Member, MemberCategory, MemberSkill, MemberPreference | 완료 | Swagger 설명 중 "STEP 11에서 발송" 문구를 갱신함 | s10, s12 |
| 소셜 로그인 시작·콜백 (카카오·네이버·Google) | components/auth/SocialButtons, auth.ts socialStartUrl | GET (이동) | /auth/{kakao,naver,google}, /auth/{p}/callback, /auth/social/providers | C/auth/social-auth.controller | S/auth/social/social-auth.service, social-providers | AuthAccount(KAKAO·NAVER·GOOGLE), Redis `oauth:state:*` | **구현 · 실제 공급자 미검증** | 개발자센터 인증 정보 필요 (docs/SOCIAL_LOGIN_GUIDE.md) | s13, s13fe |
| 소셜 신규 가입·연결 대기 | components/auth/SocialSignup, socialApi.pending/signup/linkPending/cancelPending | GET/POST/POST/DELETE | /auth/social/pending, /auth/social/signup, /auth/social/link-pending | 〃 | 〃 | Member, AuthAccount, Wallet(초기 3 TC 1회), Redis `oauth:signup:*` | 완료 (STEP 13) | – | s13, s13fe |
| 소셜 계정 관리 | components/my/SocialAccounts, socialApi.accounts/unlink | GET/DELETE | /auth/social-accounts, /auth/social-accounts/:provider | 〃 | 〃 | AuthAccount | 완료 (STEP 13) | – | s13, s13fe |
| 이메일 인증 | – | – | – | – | – | – | **미구현** | SMTP 필요 | – |

### 2-2. 재능·검색

| 기능 | 프론트 파일 | Method | Endpoint | Controller | Service | Prisma 모델 | 상태 | 수정 필요 | 테스트 |
|---|---|---|---|---|---|---|---|---|---|
| 목록·검색·필터·정렬·페이지 | `lib/api/talents.ts` searchTalents 외 | GET | /talents?q,category,mode,region,hours,maxCoin,sort,page,pageSize,ids | C/talent/talent.controller `search` | S/talent/talent.service `search` | Talent, Member | 완료 | – | s6, s12 |
| 지역 목록 | talents.ts getTalentRegions | GET | /talents/regions | 〃 | 〃 | Talent | 완료 | – | s6 |
| 상세 | talents.ts getTalentDetail | GET | /talents/:id | 〃 (Optional JWT) | 〃 (비공개 재능은 본인만) | Talent, TalentAvailability, TalentBlockedDate | 완료 | – | s6, s12 |
| 예약 가능 시간 | talents.ts getTalentAvailability | GET | /talents/:id/availability | 〃 | 〃 | + Booking | 완료 | – | s6 |
| 등록 | talents.ts createTalent | POST | /talents | 〃 | 〃 | Talent, TalentAvailability, TalentBlockedDate | 완료 | – | s6, s12 |
| 수정·삭제(비활성)·공개 상태·이미지 | talents.ts update/deactivate/setStatus/image | PATCH/DELETE/PUT | /talents/:id, /:id/status, /:id/image | 〃 | 〃 `getOwned` (소유자 아니면 403) | Talent | 완료 | – | s6, s12(타인 403) |
| 관심 재능 | talents.ts bookmark/unbookmark/getSaved/getIds | PUT/DELETE/GET | /talents/:id/bookmark, /talents/bookmarks(/ids) | 〃 | S/talent/talent-bookmark.service | TalentBookmark | 완료 | **STEP 12 수정**: 동시에 여러 번 누르면 500 → 멱등 처리 | s10, s12 |
| 내 재능 | talents.ts getMyTalents | GET | /members/me/talents | C/member | S/talent `myTalents` | Talent | 완료 | – | s10 |
| 추천 검색어 | talents.ts getPopularKeywords | – | (API 없음, 정적 상수) | – | – | – | 일부 | 검색 로그 API가 생기면 교체. 화면 문구는 "추천 검색어" | – |

### 2-3. 신청·예약·거래·Time Coin

| 기능 | 프론트 파일 | Method | Endpoint | Controller | Service | Prisma 모델 | 상태 | 수정 필요 | 테스트 |
|---|---|---|---|---|---|---|---|---|---|
| 신청 | `lib/api/bookings.ts` create | POST | /bookings | C/booking/booking.controller `create` | S/booking/booking.service `create` | Booking, BookingStatusHistory, ChatRoom | 완료 | – | s6, s12 |
| 보낸·받은·전체 목록 | bookings.ts list, `lib/api/activity.ts` | GET | /bookings/me, /received, /all (?status, statusGroup, page, pageSize≤30) | 〃 | 〃 `list` | Booking | 완료 | 탭 이름을 "진행 중"에서 "대기·수락·분쟁"으로 바꿈 (ACTIVE 그룹은 CONFIRMED 제외) | s6, B |
| 상세 | bookings.ts detail | GET | /bookings/:id | 〃 | 〃 `detail` (참여자 아니면 404) | Booking, History, CoinLock, Settlement, TradeDispute | 완료 | – | s6, s12(타인 404) |
| 수락·거절 | bookings.ts accept/reject | PATCH | /bookings/:id/accept, /reject | 〃 | 〃 `transition` (제공자만) | Booking, History, ChatMessage(SYSTEM) | 완료 | – | s6, s12 |
| 취소 | bookings.ts cancel (Idempotency-Key) | PATCH | /bookings/:id/cancel | 〃 | S/booking/trade.service `cancel` | Booking, Wallet, CoinLock, CoinLedger(REFUND), IdempotencyRecord, OutboxEvent | 완료 | – | s8, s15 |
| 거래 확정 (코인 잠금) | bookings.ts confirm (Idempotency-Key) | POST | /bookings/:id/confirm | 〃 | trade.service `confirm` (신청자만, 금액은 서버가 계산) | Wallet, CoinLock, CoinLedger(LOCK), IdempotencyRecord, OutboxEvent | 완료 | – | s8, s12, s15 |
| 완료 확인·정산 | bookings.ts complete (Idempotency-Key) | POST | /bookings/:id/complete | 〃 | trade.service `complete` | Wallet, CoinLock, Settlement, CoinLedger(SETTLE_*), IdempotencyRecord, OutboxEvent | 완료 | 한쪽만 확인한 거래를 자동으로 처리하는 기능 없음 (정책 미확정) | s8, s12, s15 |
| 분쟁 신고 | bookings.ts dispute | POST | /bookings/:id/dispute | 〃 | trade.service `dispute` | TradeDispute | **일부** | 신고만 가능. 운영자 해결 API 없음 (4장) | s8 |
| 잔액 / 이력 / 요약 / 통계 | `lib/api/wallet.ts`, store/walletStore | GET | /wallet/me, /me/history, /me/summary, /me/statistics | C/wallet/wallet.controller | S/wallet/wallet-query.service | Wallet, CoinLedger | 완료 | – | s8, s12 |
| 일정 변경 제안 | – | – | – | – | – | – | **미구현** | 스키마 추가 필요 (4장) | – |
| 결제 지표 / 정합성 점검 (STEP 15) | – (운영자용) | GET | /health/payments, /admin/payments/reconciliation | C/payment/payment-admin.controller | S/payment/payment-metrics, reconciliation.service | Wallet, CoinLedger, CoinLock, Settlement, OutboxEvent | 완료 | 관리자만 (REALTIME_METRICS_OPEN=true 인스턴스 예외). 화면 없음 | s15 |

> STEP 15: 확정·완료 확인·취소·신고는 `PaymentTransaction` 안에서 처리되고, 오류 응답에 `code`·`retryable` 이 붙는다 (기존 `message` 그대로). 자세한 내용은 `PAYMENT_TRANSACTION.md`.

### 2-4. 채팅

| 기능 | 프론트 파일 | Method | Endpoint | Controller | Service | Prisma 모델 | 상태 | 수정 필요 | 테스트 |
|---|---|---|---|---|---|---|---|---|---|
| 방 목록·검색 | `lib/api/chat.ts` rooms | GET | /chat/rooms?filter,q | C/chat/chat.controller | S/chat/chat.service `listRooms` | ChatRoom, ChatParticipant, ChatMessage | 완료 | – | s7 |
| 안 읽은 수 | chat.ts unreadCount | GET | /chat/unread-count | 〃 | 〃 | ChatParticipant, ChatMessage | 완료 | – | s7 |
| 방 상세 / 예약별 방 | chat.ts room/byBooking | GET | /chat/rooms/:roomId, /chat/rooms/by-booking/:bookingId | 〃 | 〃 `assertRoom` (참여자만) | ChatRoom | 완료 | – | s7, s12(타인 차단) |
| 메시지 조회 | chat.ts messages | GET | /chat/rooms/:roomId/messages?before,after,limit | 〃 | 〃 | ChatMessage | 완료 | – | s7, s12 |
| 메시지 전송·읽음·입력 중 | store/chatStore (Socket.IO) | WS | `message:send`, `message:read`, `typing` | gateway/chat.gateway | chat.service | ChatMessage, ChatParticipant | 완료 | STEP 14: Redis adapter(다중 서버), 오류 코드·retryable, 충돌 감지, 방 잠금 순서 보장 | s7, B, s14(E2E 27·부하) |
| 읽음 (REST) | – | POST | /chat/rooms/:roomId/read | 〃 | 〃 | ChatParticipant | 미호출 | 소켓 `message:read`로 대신함. 유지 (소켓을 못 쓰는 환경용) | s7 |
| 실시간 지표 | – | GET | /health/realtime | C/chat/realtime-status.controller | S/chat/socket-metrics.service | – | 완료 (STEP 14) | 관리자 또는 `REALTIME_METRICS_OPEN=true` | s14 |
| 이미지 첨부 | 버튼 비활성 "준비 중" | – | – | – | – | – | **미구현** | 파일 저장소(S3) 결정 후 | – |

### 2-5. 커뮤니티·모임·챌린지

| 기능 | 프론트 파일 | Method | Endpoint | Controller | Service | Prisma 모델 | 상태 | 수정 필요 | 테스트 |
|---|---|---|---|---|---|---|---|---|---|
| 글 목록·검색·상세·관련 글 | `lib/api/community.ts` | GET | /community/posts, /posts/:id, /posts/:id/related | C/community/post.controller | S/community/post.service | Post, PostTag, Tag, PostImage | 완료 | – | s9 |
| 글 작성·수정·삭제 | community.ts create/update/delete/getPostForEdit | POST/PATCH/DELETE/GET | /community/posts(/:id, /:id/edit) | 〃 | 〃 `getOwned` (작성자 아니면 403) | Post, PostImage, PostTag | 완료 | – | s9, s12(타인 403) |
| 후기 (거래 연결) | community.ts reviewable/talentReviews | GET | /community/posts/reviewable-trades, /community/talents/:id/reviews | 〃 | 〃 | Post(bookingId), Booking | 완료 | – | s9 |
| 이미지 업로드 | community.ts uploadPostImage | POST/DELETE | /community/images(/:id) | 〃 | 〃 | PostImage | 완료 | 로컬 디스크 저장 → S3 이전 필요 | s9 |
| 댓글·대댓글 | community.ts comments | GET/POST/PATCH/DELETE | /community/posts/:id/comments, /community/comments/:id | C/community/comment.controller | S/community/comment.service | Comment(parentId, 1단계) | 완료 | – | s9 |
| 좋아요·북마크 | community.ts setPostLike/setCommentLike/setBookmark | PUT/DELETE | /community/posts/:id/like, /comments/:id/like, /posts/:id/bookmark | C/community/reaction.controller, comment.controller | S/community/reaction.service | PostLike, CommentLike, Bookmark | 완료 | **STEP 12 수정**: 동시 요청 교착 상태로 500 → 재시도·멱등 처리 | s9, s12 |
| 인기 글·태그 | community.ts getPopular | GET | /community/popular | reaction.controller | reaction.service (Redis 캐시 300초) | Post, Tag | 완료 | – | s9 |
| 신고 | community.ts createReport | POST | /community/reports | C/community/report.controller | S/community/report.service | CommunityReport | **일부** | 접수만 가능. 관리자 처리 API 없음 | s9 |
| 내 글·댓글·북마크 | community.ts getMy* | GET | /community/me/posts, /me/comments, /me/bookmarks | 각 컨트롤러 | 각 서비스 | Post, Comment, Bookmark | 완료 | – | s9, s10 |
| 모임 목록·상세·생성·참여·탈퇴·승인·거절·마감·종료 | `lib/community/groups.ts` | GET/POST/DELETE | /community/groups … (11개) + /community/me/groups | C/community/group.controller | S/community/group.service (모임장 검증) | StudyGroup, StudyGroupMember | 완료 | – | s9, B |
| 모임 수정 | – | PATCH | /community/groups/:id | 〃 | 〃 | StudyGroup | 미호출 | 수정 화면 추가 필요 (API는 있음) | s9 |
| 챌린지 목록·상세·생성·참여·이탈·인증 | `lib/community/challenges.ts` | GET/POST/DELETE | /community/challenges … (7개) + /community/me/challenges | C/community/challenge.controller | S/community/challenge.service | Challenge, ChallengeParticipant, ChallengeCheckIn | 완료 | – | s9, B |
| 챌린지 수정·삭제, 완료 상태 | – | – | – | – | – | – | **미구현** | 완료 여부는 날짜와 진행률로 계산해 표시함 | – |
| 팔로우 | 버튼 비활성 "준비 중" | – | – | – | – | – | **미구현** | Follow 테이블 필요 (4장) | – |

### 2-6. 마이페이지·캘린더·알림·통계

| 기능 | 프론트 파일 | Method | Endpoint | Controller | Service | Prisma 모델 | 상태 | 수정 필요 | 테스트 |
|---|---|---|---|---|---|---|---|---|---|
| 대시보드·활동 요약 | `lib/api/my.ts` | GET | /members/me/dashboard, /members/me/activity-summary | C/dashboard/dashboard.controller | S/dashboard/dashboard.service | Booking, CoinLedger, Talent, Post, Comment, StudyGroup, Challenge… | 완료 | – | s10 |
| 캘린더 조회 | my.ts calendarApi.range | GET | /calendar/me?startAt,endAt | C/calendar/calendar.controller | S/calendar/calendar.service | Booking, PersonalSchedule, StudyGroup, ChallengeParticipant | 완료 | – | s10 |
| 개인 일정 CRUD | my.ts calendarApi.create/update/remove | POST/PATCH/DELETE | /calendar/me/personal-events(/:id) | 〃 | 〃 (where에 본인 id) | PersonalSchedule | 완료 | – | s10, s12(타인 차단) |
| 알림 목록·안 읽은 수·읽음·삭제 | `lib/api/notifications.ts` | GET/PATCH/DELETE | /notifications, /unread-count, /:id/read, /read-all, /:id | C/notification/notification.controller | S/notification/notification.service | Notification | 완료 | – | s11, s12 |
| 알림 설정 | notifications.ts preferences | GET/PATCH | /members/me/notification-preferences | 〃 | 〃 | MemberPreference(Json) | 완료 | 이메일·푸시 발송 없음 (서비스 내 알림만) | s11 |
| 실시간 알림 | store/notificationStore (Socket.IO) | WS | `notification:new`, `notification:unread` | gateway | notification.service | Notification | 완료 | – | s11, B |
| 공개 통계 | `lib/api/statistics.ts` publicSummary | GET | /statistics/public/summary | C/statistics/statistics.controller | S/statistics/statistics.service (Redis 캐시 600초) | Member, Booking, Talent | 완료 | – | s11 |
| 내 통계 | statistics.ts | GET | /statistics/me/summary, trades, wallet, categories, community, activity | 〃 | 〃 | Booking, CoinLedger, Post… | 완료 | – | s11 |
| 서버 상태 | `lib/api/health.ts` | GET | /health | app.controller | app.service | (MySQL·Redis ping) | 완료 | – | 수동 |

### 2-7. 프론트가 호출하지만 백엔드에 없는 Endpoint

**없음.** 프론트의 모든 경로가 백엔드 라우트와 일치한다 (grep으로 대조).

## 3. STEP 12에서 수정한 API·연동

| 구분 | 파일 | 변경 |
|---|---|---|
| 백엔드 버그 | `backend/src/repository/community/reaction.repository.ts` | 같은 사용자가 글·댓글 좋아요를 동시에 여러 번 보내면 MySQL 교착 상태(P2034)로 **500**이 났다. `idempotentWrite`로 교착 상태면 최대 2번 다시 시도하고, UNIQUE 위반(P2002)이면 이미 반영된 것으로 보고 성공 처리한다. 좋아요 취소와 북마크에도 같은 방식을 적용했다 |
| 백엔드 버그 | `backend/src/service/talent/talent-bookmark.service.ts` | 관심 재능 `upsert`가 동시 요청에서 UNIQUE 위반을 그대로 던져 **500**이 났다. `create` 후 P2002면 저장된 것으로 처리하도록 바꿨다 |
| Swagger | `backend/src/config/swagger/swagger.config.ts`, `controller/member/member.controller.ts` | 설명(그룹, 응답 형식, 인증, 검증, Socket.IO 문서 위치)과 버전 `0.12.0`을 갱신했다. 예전 문구 "알림은 STEP 11에서 발송"을 고쳤다 |
| 프론트 client | `frontend/src/lib/api/client.ts` | 오류 메시지를 한국어로 바꾸고 5xx 내용을 숨겼다. refresh 결과를 3종으로 구분했다 |
| 프론트 인증 상태 | `frontend/src/store/authStore.ts`, `components/layout/AppShell.tsx`, `Header.tsx`, `components/auth/AuthUI.tsx`, `store/chatStore.ts` | 서버에 연결하지 못하면 로그인 화면으로 보내지 않는다 (`unavailable` 상태, 다시 시도 버튼). 채팅 소켓의 토큰 재발급이 네트워크 오류로 실패해도 로그아웃시키지 않는다 |
| 임시 데이터 | `frontend/src/lib/api/talents.ts`, `frontend/src/mocks/talentDetails.ts`(삭제), `frontend/.env.example` | 추천 검색어를 mock에서 정적 상수로 옮겼다. 사용처가 없는 mock 파일을 삭제했다. `NEXT_PUBLIC_USE_MOCK` 기본값을 `false`로 바꾸고 설명을 고쳤다 |
| 화면 문구 | `frontend/src/components/bookings/BookingManager.tsx` | 서버의 ACTIVE 그룹(대기·수락·진행·분쟁, 확정 제외)과 맞지 않던 탭 이름 "진행 중"을 "대기·수락·분쟁"으로 바꿨다 |

`mocks/data.ts`는 `/design-system` 쇼케이스 전용이라 남겼다. 서비스 화면에서는 import하지 않는다 (grep 확인).

## 4. 남은 미연동·추가 개발

| 항목 | 상태 | 필요한 작업 | 스키마 변경 |
|---|---|---|---|
| 소셜 로그인 | 미구현 | STEP 13. OAuth 전략과 콜백 | `AuthProvider` enum 확장, `(memberProvider, memberProviderId)` unique 추가 권장 |
| 메일 발송 (비밀번호 재설정·이메일 인증) | 미구현 | SMTP 또는 메일 API | 없음 |
| 파일 저장소 (S3) | 미구현 | 업로드 저장 위치 이전 | 없음 (URL 형식만) |
| 분쟁 해결 (운영자) | 일부 | 관리자 API와 환불·정산 처리 | TradeDispute에 결과·처리자·메모 컬럼, LedgerType에 조정 유형 |
| 한쪽만 완료 확인한 거래의 자동 처리 | 미구현 | 스케줄러 정책 결정 | 없음 |
| 커뮤니티 신고 처리 | 일부 | 관리자 API | 상태 컬럼 필요 가능성 |
| 팔로우 | 미구현 | API와 화면 | Follow 테이블 신규 |
| 일정 변경 제안 | 미구현 | API와 화면 | 제안 테이블 신규 |
| 채팅 이미지 첨부 | 미구현 | S3 결정 후 | ChatMessage 타입 확장 |
| 모임 수정 화면 | 미호출 | 화면만 추가 (API 있음) | 없음 |
| 외부 AI API | 미구현 | 기능 정의 후 | – |
| 결제(PG) | 범위 제외 | Time Coin은 현금이 아닌 서비스 내부 포인트 | – |

스키마 변경이 필요한 항목은 **승인 후** 진행한다. 이번 STEP에서는 스키마를 바꾸지 않았다.

## 5. 외부 API

| 항목 | 상태 | 필요한 환경변수 (제안, 아직 코드에서 사용하지 않음) |
|---|---|---|
| 카카오 로그인 | 미연동 | `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET`, `KAKAO_CALLBACK_URL` |
| 구글 로그인 | 미연동 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` |
| 네이버 로그인 | 미연동 | `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`, `NAVER_CALLBACK_URL` |
| 메일 | 미연동 | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` |
| S3 | 미연동 | `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` |
| 웹 폰트 CDN | 사용 중 | Pretendard (jsDelivr) |

## 6. 환경변수 (이름만, `.env.example` 기준)

| 위치 | 변수 |
|---|---|
| 루트 (docker compose) | `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_PORT`(3308), `REDIS_PASSWORD`, `REDIS_PORT`(6380) |
| backend | `NODE_ENV`, `PORT`(4000), `WEB_ORIGIN`(CORS), `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ISSUER`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `JWT_REFRESH_SHORT_EXPIRES_IN`, `REFRESH_PREFIX`, `BLACKLIST_PREFIX`, `PASSWORD_RESET_TTL`, `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_SECONDS`, `COOKIE_SECURE`, `PUBLIC_API_ORIGIN`, `UPLOAD_DIR`, `SOCKET_REDIS_ADAPTER`·`SOCKET_ADAPTER_KEY`·`REALTIME_METRICS_OPEN`(STEP 14) |
| backend (1회성 스크립트) | `SEED_CREATOR_EMAIL` (README 안내) |
| frontend | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_USE_MOCK`(기본 false), `NEXT_PUBLIC_SOCKET_URL`(주석) |

`.env.example`에는 예시값만 있다. 실제 `.env`와 `.env.local`은 `.gitignore` 대상이다.

## 7. 인프라

| 항목 | 상태 |
|---|---|
| Docker Compose | MySQL 8 (3308), Redis 7 (6380). 앱 컨테이너 없음 |
| Dockerfile, GitHub Actions, AWS EC2 | **없음.** 배포 단계에서 추가 |

## STEP 16 — 파일 업로드·메일 (외부 API)

자세한 내용: `S3_INTEGRATION_GUIDE.md`, `EMAIL_INTEGRATION_GUIDE.md`, `EXTERNAL_API_STATUS.md`, `EXTERNAL_API_TEST_REPORT.md`

| 기능 | 프론트 파일 | Method | Endpoint | 상태 |
|---|---|---|---|---|
| 업로드 주소 발급 | `lib/api/upload.ts` uploadFile | POST | /uploads/presigned-url | 완료 |
| 저장소 직접 업로드 | 〃 (XHR, 진행률) | POST | S3 Presigned POST / 로컬 `/uploads/local/{token}` | 완료 |
| 업로드 완료(서버 검증) | 〃 | POST | /uploads/{id}/complete | 완료 |
| 파일 조회(채팅 이미지 서명 주소) | `components/chat/ChatImage.tsx` | GET | /uploads/{id} | 완료 |
| 업로드 취소·삭제 | `lib/api/upload.ts` discardUpload | DELETE | /uploads/{id} | 완료 |
| 공개 이미지 | `assetUrl` (`/api/files/…`) | GET | /files/{id} | 완료 |
| 프로필 이미지 | `lib/api/auth.ts` uploadProfileImage | PUT | /members/me/profile-image `{ fileId }` | 완료 (multipart 도 호환) |
| 재능 이미지 | `lib/api/talents.ts` uploadTalentImage | PUT | /talents/{id}/image `{ fileId }` | 완료 (multipart 도 호환) |
| 게시글·모임·챌린지 이미지 | `lib/api/community.ts` uploadPostImage | POST | /community/images `{ fileId }` | 완료 (multipart 도 호환) |
| 채팅 이미지 | `store/chatStore.ts` sendMessage | Socket | `message:send { attachmentId }` | 완료 |
| 이메일 인증 메일 (재)발송 | `components/my/EmailVerifyBanner.tsx` | POST | /auth/email-verification | 완료 |
| 이메일 인증 확인 | `components/auth/VerifyEmailResult.tsx` (`/verify-email`) | POST | /auth/email-verification/confirm | 완료 |
| 회원 응답 `emailVerified` | `lib/api/auth.ts` Member | – | /auth/me 등 | 완료 |

- 공통 화면 상태: `lib/useImageUpload.ts` + `components/common/UploadProgress.tsx` — 준비 → 진행률 → 확인 중 → 완료 / 용량 초과·형식 오류(다른 파일 안내) / 실패(다시 시도) / 취소.
- 회원가입 화면에는 이미지 입력이 없다 (프로필 이미지는 마이페이지에서 등록).
