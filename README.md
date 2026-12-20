# TimeMate (타임메이트)

> 당신의 시간은 소중하고 가치 있다. — 1시간 = 1 Time Coin

시간을 기반으로 재능을 교환하는 플랫폼입니다.

## 구조

```
timemate/
├─ frontend/   Next.js 16.4 (App Router, TypeScript, Tailwind CSS 4, Zustand)
├─ backend/    NestJS 12.4 · CLI 12.0.12 (ESM, Vitest) · Prisma 6.4.1 · Passport + JWT
├─ docker-compose.yml   TIMEMATE 전용 MySQL 8.0 + Redis 7.4
└─ package.json   루트 실행 스크립트
```

### 버전 기준 (학원 수업 버전과 통일)

| 패키지 | 버전 |
|---|---|
| Next.js | 16.4.x |
| NestJS | 12.4.x (`~12.4.2`) |
| Nest CLI | 12.0.12 |
| Prisma | 6.4.1 |

### frontend/src

| 경로 | 내용 |
|---|---|
| `app/globals.css` | **디자인 토큰** (Tailwind `@theme`: 컬러·타이포·radius·shadow·애니메이션) + `page-container`, `focus-ring` 유틸 |
| `components/brand` | 로고: 두 화살표가 맞물려 순환하는 심볼(SVG). 원본 이미지·SVG는 `docs/brand/` |
| `components/common` | Button, Input / PasswordInput / SearchInput / Textarea, Select, Modal / ConfirmModal, Toaster, Dropdown, Tooltip, Skeleton, Pagination, Badge, Avatar, Tabs, Chip, Rating, EmptyState / ErrorState, Card, SectionHeader, Spinner, RelativeTime |
| `components/domain` | TalentCard(+Skeleton), ProfileCard(+Skeleton), CoinCard, ReviewCard, PostCard, ChatMessage, NotificationItem, Calendar, TradeStatusBadge |
| `components/layout` | AppShell, Header(다크 네이비), MobileMenu(햄버거), Navigation(하단 탭), Sidebar, Footer, PageHeader, ComingSoon |
| `app/(main)` | 메인 `/` · 서비스 소개 `/onboarding` — 비회원 접근 가능, 히어로가 헤더에 붙는 레이아웃 (`AppShell requireAuth={false} flush`) |
| `components/about` | 서비스 소개 섹션 (AboutHero, Intro, Values, How, TimeCoin, Persona) |
| `app/(public)` | 비회원도 볼 수 있는 탐색 페이지: `/talents`, `/talents/[id]` |
| `components/talents` | 재능 찾기(TalentSearchPage, FilterPanel, useTalentQuery) · 재능 상세(TalentDetailPage, ApplyCard, ScheduleTable) |
| `lib/talentQuery.ts` | 검색 조건 ↔ URL 쿼리 변환 (q, category, mode, region, hours, affordable, minRating, provider, sort, page) |
| `components/home` | 메인 페이지 섹션 (Hero, CoinSection, CategorySection, TalentSection, HowItWorks, RecentActivity, BottomCta) |
| `app/(service)` | 로그인 후 서비스 영역 (Header + 하단 탭, 로그인 가드) |
| `app/(auth)` | 비회원 영역 (온보딩·로그인·회원가입·비밀번호 찾기·약관) |

### 디자인 토큰 사용법 (Tailwind 클래스)

| 용도 | 클래스 |
|---|---|
| 브랜드 | `bg-navy` `bg-point` `bg-sub` `bg-secondary` (+ `-hover` `-soft` `-strong`) |
| 배경 | `bg-bg`(페이지) `bg-surface`(카드) |
| 글자 | `text-fg` `text-fg-secondary` `text-fg-muted` `text-fg-disabled` |
| 선 | `border-border` `border-divider` |
| 상태 | `text-success` `bg-error-soft` `text-warning` `text-info` … |
| 타이포 | `text-display` `text-h1`~`text-h4` `text-body-lg/md/sm` `text-caption` `text-button` `text-label` |
| 레이아웃 | `page-container`(최대 1280px) · 간격 4px 단위(`p-4`=16px) · breakpoint `md`(768) `lg`(1024) |
| `store` | Zustand: auth, wallet(코인 원장), notification, toast |
| `lib/coin/ledger.ts` | Time Coin 원장 순수 함수 (LOCK / 해제 / 정산, 중복 정산 방지) |
| `lib/api` | API 클라이언트 (mock ↔ NestJS 전환 지점) |
| `mocks/data.ts` | **테스트용 데이터** |
| `types` | 도메인 타입 (User, Talent, Trade, Wallet, CoinTx, Post …) |

## 포트 (학원 프로젝트와 분리)

| 서비스 | 주소 | 비고 |
|---|---|---|
| Frontend (Next.js) | http://localhost:3100 | |
| Backend (NestJS) | http://localhost:4000/api | Swagger: http://localhost:4000/api-docs |
| MySQL | localhost:3308 | 컨테이너 `timemate-mysql`, DB `timemate` |
| Redis | localhost:6380 | 컨테이너 `timemate-redis` (비밀번호 필수) |

학원 프로젝트가 쓰는 3306 / 6379 / 8001 / 8080 / 10000 / 3000 포트는 사용하지 않는다.

## 실행

```bash
npm run install:all     # 최초 1회
cp .env.example .env                    # 루트: docker compose 용 비밀번호 (실제 값으로 변경)
cp backend/.env.example backend/.env    # 백엔드: DB/Redis/JWT 설정 (실제 값으로 변경)
npm run infra:up        # MySQL + Redis 실행
npm run db:migrate      # Prisma 마이그레이션 적용
npm run dev:backend     # http://localhost:4000/api/health  → mysql/redis 상태 포함
npm run dev:frontend    # http://localhost:3100
```

- 디자인 시스템 확인: http://localhost:3100/design-system
- `.env` 파일은 Git 에 올리지 않는다 (`.gitignore`). 예시는 `.env.example` 에만 작성한다.

## 인증 (STEP 5)

| 화면 | 경로 |
|---|---|
| 로그인 | `/login` (`?next=` 로 이전 페이지 복귀) |
| 회원가입 (4단계) | `/signup` |
| 비밀번호 찾기 / 재설정 | `/find-password`, `/reset-password?token=` |
| 신규 회원 온보딩 | `/welcome` (`/onboarding` 은 서비스 소개) |

- 토큰: HttpOnly 쿠키 `accessToken`(15분, path=/) · `refreshToken`(7일 또는 세션, path=/api/auth). localStorage 저장 없음
- Redis: `refresh:{memberId}:{sessionId}` = Refresh Token SHA-256 해시 / `blacklist:{jti}` / `reset:{hash}` / `rate:*`
- Refresh Rotation: 재발급 때마다 교체, 이전 토큰 재사용 시 세션 폐기
- 비밀번호 재설정 메일 발송은 **미구현** — 개발 환경에서는 백엔드 콘솔에 링크가 출력된다
- 백엔드 구조는 학원(threetier) 계층형 구조: `controller / service / repository / module / domain(dto·response)`

## 실제 API / 임시 데이터 구분

| 영역 | 현재 | 실제 연동 계획 |
|---|---|---|
| 서버 상태 확인 | **[API]** `GET /api/health` | 완료 |
| 로그인 상태 | **[API]** Passport + JWT `/api/auth/*`, `/api/members/me*` | 완료 (STEP 5) |
| 코인 잔액/내역/통계 | **[API]** `/api/wallet/me`, `/me/history`, `/me/summary`, `/me/statistics` (조회 전용) | 완료 (STEP 8). 클라이언트 mock 원장은 삭제 |
| 재능 검색·상세·등록·수정·비활성화·이미지 | **[API]** `/api/talents*`, `/api/members/me/talents` (이미지: `backend/uploads/talents` 로컬 저장, git 제외) | 완료 (STEP 6) |
| 예약 가능 일정·재능 신청·수락/거절/취소 | **[API]** `/api/talents/:id/availability`, `/api/bookings*` (+ 상태 이력) | 완료 (STEP 6) |
| 거래 확정·완료 확인·정산·취소 반환·문제 신고 | **[API]** `POST /api/bookings/:id/confirm`, `/complete`, `/dispute`, `PATCH /cancel` | 완료 (STEP 8). 분쟁 해결(관리자)은 미구현 |
| 추천·인기 재능 | **[API]** `GET /api/talents?sort=recommended`, `sort=popular` (신청 수 기준) | 평점 기반 정렬은 후기 기능 이후 |
| 거래 인증 후기 | **[API]** `GET /api/community/talents/:id/reviews` — 완료 거래 참여자의 교환 후기 글 (별점 없음) | 완료 (STEP 9). 별점·평점은 미구현 (재능 헤더의 "후기 없음" 평점 표시는 그대로) |
| 인기 검색 키워드 | [MOCK] `lib/api/talents.ts` | `/api/search/keywords/popular` |
| 거래 채팅 (실시간) | **[API]** Socket.IO `/socket.io` + `/api/chat/*` ([docs/socket-events.md](docs/socket-events.md)) | 완료 (STEP 7). 이미지 첨부는 미지원 |
| 최근 활동 (거래·예약·채팅) — 홈 요약 | [MOCK] `lib/api/activity.ts` | 마이페이지 대시보드는 실제 API(STEP 10). 홈 요약 카드는 아직 MOCK |
| 관심(하트) 재능 · 저장한 콘텐츠 | **[API]** `PUT/DELETE /api/talents/:id/bookmark`, `GET /api/talents/bookmarks(/ids)` (+ 게시글 북마크) | 완료 (STEP 10). localStorage 저장은 삭제 |
| 커뮤니티 (글·댓글·좋아요·북마크·검색·모임·챌린지·신고) | **[API]** `/api/community/*` + Socket.IO 커뮤니티 이벤트 | 완료 (STEP 9) |
| 마이페이지 (대시보드·프로필·캘린더·개인 일정·계정 설정·탈퇴) | **[API]** `/api/members/me/*`, `/api/calendar/me*`, `/api/auth/password`·`logout-others`·`withdrawal` | 완료 (STEP 10). 알림 설정 6개 항목은 STEP 11 에서 실제 발송에 적용 |
| 알림 (헤더 드롭다운·알림 센터·리마인더·수신 설정) | **[API]** `/api/notifications*`, `/api/members/me/notification-preferences` + Socket.IO `notification:*` | 완료 (STEP 11). 이메일·SMS·푸시는 발송 시스템이 없어 미연동 |
| 성장 통계 · 공개 통계 | **[API]** `/api/statistics/me/*`, `/api/statistics/public/summary` | 완료 (STEP 11). 관리자 통계는 권한 구조가 없어 미구현 |

코드에서 `[MOCK]` / `[API]` 주석으로 구분합니다. `NEXT_PUBLIC_USE_MOCK=false` 로 전환합니다.

## 재능·신청 (STEP 6)

- 시간대: Asia/Seoul. 주간 가능 시간은 KST "하루 중 분", 예약 시각은 UTC 로 저장하고 API 는 `+09:00` 으로 응답
- 진행 시간 1~8시간(60분 단위), 필요 코인 = 시간(서버 계산). 시작 시각은 가능 시간대 안에서 30분 단위, 오늘부터 60일까지
- 동시 신청 방지: 트랜잭션(READ COMMITTED) + 제공자·신청자 회원 행 `SELECT … FOR UPDATE` 후 겹침 검사
- 상태 변경: `UPDATE … WHERE status = 현재상태` 조건부 변경 → 동시에 처리되면 한 쪽만 성공, 나머지 409
- `PUBLIC_API_ORIGIN`, `UPLOAD_DIR` 환경변수 (backend/.env.example 참고)

## Time Coin (STEP 8)

- 단위: 1시간 = 1 TC, 정수. 잔액의 원본은 MySQL `tbl_wallet` (사용 가능 `availableBalance` + 잠금 `lockedBalance`)
- 신규 회원: 가입 트랜잭션 안에서 지갑 생성 + 3 TC 지급. 기존 회원: `cd backend && npm run build && npm run wallet:backfill` (멱등 — 여러 번 실행해도 1번만 지급)
- 흐름: 신청(PENDING) → 수락(ACCEPTED) → **신청자 거래 확정**(CONFIRMED, 코인 LOCK) → 시작 시각 이후 **양쪽 완료 확인** → 정산(COMPLETED)
  - "진행 중"은 DB 상태가 아니라 시작 시각이 지난 CONFIRMED 를 화면에서 표시
  - 시작 전 취소: 신청자(PENDING·ACCEPTED·CONFIRMED)·제공자(CONFIRMED) 가능, 잠긴 코인 전액 반환, 위약금 없음
  - 시작 후: 취소 불가, 문제 신고(DISPUTED) → 정산 보류. 관리자 해결 API 는 아직 없음
- 정합성: 한 트랜잭션(READ COMMITTED) 안에서 예약 행 → 지갑 행 순서로 `SELECT … FOR UPDATE`, 잔액은 `UPDATE … WHERE available >= n` 조건부 변경,
  원장 `idempotencyKey`·CoinLock/Settlement/TradeDispute `bookingId` UNIQUE, 잔액 음수 금지 CHECK 제약. 이벤트는 커밋 후에만 발행(현재 로그)
- 화면: `/my/coin`(지갑·요약·차트), `/my/coin/history`(필터·기간·페이지), `/my/trades/[id]`(거래 요약·진행 상황·이력). 잔액은 서버 값만 표시

## 거래 채팅 (STEP 7)

- 예약 1건 = 채팅방 1개. 신청 트랜잭션에서 방·참여자 2명·첫 시스템 메시지를 함께 만든다. 채팅방 생성 API 없음
- 기존 예약: `cd backend && npm run build && npm run chat:backfill` (멱등 — 상태 이력마다 시스템 메시지 1개)
- 소켓 인증은 HttpOnly 쿠키, Origin 검사, 이벤트마다 만료·참여자 확인. 메시지는 MySQL 저장 후에만 전달, `clientMessageId` 로 중복 방지
- 거래 알림(시스템 메시지)은 상태 이력과 같은 트랜잭션에서 저장, 실시간 전달은 커밋 후. 거래 버튼은 기존 REST(STEP 6·8)를 그대로 사용
- 화면: `/chat`, `/chat/[roomId]` — 데스크톱 3단 / 태블릿 거래 패널 drawer / 모바일 하단 시트. 헤더·하단 탭에 안 읽은 수 배지
- 이벤트 명세·Nginx(WSS) 설정·보안 점검: [docs/socket-events.md](docs/socket-events.md)

## 커뮤니티 (STEP 9)

- 화면: `/community`(피드·검색·카테고리·인기), `/community/[id]`, `/community/write`, `/community/groups`, `/community/challenges`, `/my/community`(커뮤니티 활동, STEP 10). 목록·상세는 비회원도 열람
- 작성자·신고자는 JWT 회원. 좋아요·북마크는 (회원, 대상) 복합 UNIQUE, 카운터는 원자적 증감(Raw SQL). 화면은 Optimistic Update 후 실패 시 되돌림
- 검색: MySQL(제목·본문·닉네임·태그) + 카테고리·기간·태그 필터, URL 쿼리 반영 + 400ms debounce. Elasticsearch 미사용
- Redis(장애 시에도 서비스 계속 — fail-open): 조회수 24시간 중복 방지, 인기 글·태그 캐시 5분, 작성 빈도 제한. 원본은 MySQL
- 인기 점수(7일): 좋아요×3 + 댓글×2 + 조회×0.2, 같으면 최신순
- 모임: 신청·수락은 모임 행 `SELECT … FOR UPDATE` 후 인원 재집계 → 동시 신청에도 정원 초과 없음. 그룹 채팅은 없음
- 챌린지: 인증은 하루 1회(`UNIQUE(participantId, checkInDate)`), 날짜는 서버 KST, 기간 안에서만. 진행률은 서버 계산
  - 예시 챌린지 4개: `cd backend && npm run build && SEED_CREATOR_EMAIL=<기존 회원 이메일> npm run challenge:seed` (제목 기준 멱등, isSample 표시)
- 신고: `POST /api/community/reports` 만 제공 — 중복 409, 24시간 10건, 자동 삭제 없음. 조회·처리 API 는 관리자 권한 검증 도입 전까지 만들지 않음
- 교환 후기: COMPLETED 거래 참여자만 "거래 인증" 표시, 거래 id 는 응답에 없음. 재능 상세 "후기" 영역에 표시
- 실시간 이벤트: [docs/socket-events.md](docs/socket-events.md) 의 "커뮤니티 실시간 이벤트" · 학습 정리: [docs/step9-community.md](docs/step9-community.md)

## 마이페이지 (STEP 10)

- 화면: `/my`(대시보드) · `/my/profile` · `/my/calendar` · `/my/talents` · `/my/trades` · `/my/coin` · `/my/community` · `/my/bookmarks` · `/my/settings`
  (예전 주소 `/my/dashboard`→`/my`, `/my/posts`→`/my/community`)
- 대시보드·성장 기록은 실제 DB 집계만 표시. 코인 LOCK·반환은 적립·사용 실적에 넣지 않음. Redis 캐시 없음
- 통합 캘린더: 재능 교환(수락 이후) · 스터디(승인·모임장) · 챌린지(참여 중) · 개인 일정을 `CalendarEvent` 하나로 변환해 응답. 한 번에 최대 62일
  - 개인 일정만 수정·삭제 가능. 캘린더에서 거래·모임을 지워도 실제 거래는 바뀌지 않음. 시간 정보가 없는 모임·챌린지는 종일 일정
- 계정 보안: 비밀번호 변경·다른 기기 로그아웃 → 다른 기기 Refresh 세션 삭제 + 그 시각 이전 Access Token 무효(Redis `revoked-before`) + 소켓 끊기
- 회원 탈퇴(승인 정책): 끝나지 않은 거래(대기·수락·확정·진행·분쟁) / 잠긴 코인 / 운영 중인 모임(모임장)이 있으면 차단.
  탈퇴 시 남은 코인 소멸(원장 `WITHDRAWAL_FORFEIT`) + 개인정보 비식별화(행은 남김, status=WITHDRAWN). 거래·정산·원장·채팅은 보존하고 "탈퇴한 회원"으로 표시
- 학습 정리: [docs/step10-mypage.md](docs/step10-mypage.md)

## 알림 · 통계 (STEP 11)

- 화면: 헤더 알림 드롭다운, `/notifications`(알림 센터 — 필터 8개, 오늘/어제/이전), `/my/stats`(성장 통계), 메인 공개 통계 4개
- 알림 원본은 MySQL `tbl_notification` (추가 전용 마이그레이션 `20261220133622_step11_notification`). Socket.IO 는 `user:{memberId}` 방 실시간 전달만
- 거래·정산 로직은 그대로 두고, 커밋 후 이벤트 → 상태 이력을 읽어 알림 생성. (recipientId, eventKey) UNIQUE 로 중복 방지. 본인 행동은 알리지 않음(챌린지 목표 달성만 예외)
- 스케줄러(`@nestjs/schedule`): 확정 예약 24시간 전·1시간 전 리마인더(매분), 거래 알림 유실 복구(5분), 챌린지 시작·종료·오늘 인증 리마인더(10분)
- 수신 설정: STEP 10 `MemberPreference.notificationPreferences` JSON 을 6개 키(booking·coin·chat·community·challenge·reminder)로 확장. 옛 `trade` 값은 booking·coin 기본값. 계정 보안 알림은 끌 수 없음
- 통계: 시간은 정산 완료 거래만, 코인은 정산 원장만(잠금·반환·초기 지급 제외). 서버에서 일·주·월 묶음으로 집계해 숫자만 전달. 히트맵은 거래 완료·인증·글·댓글(로그인 제외). 배지 6개는 저장 없이 계산, 코인 지급 없음. 공개 통계는 Redis 10분 캐시(fail-open)
- 학습 정리: [docs/step11-notifications-stats.md](docs/step11-notifications-stats.md)

## Next.js 16 주의사항

- `cacheComponents` 활성화 상태 → 렌더 중 `Date.now()`/`new Date()` 금지 (`useNow`, `RelativeTime` 사용)
- 동적 라우트에서 `usePathname` 은 `PathnameBoundary`(Suspense) 안에서만 사용
- `params` 는 Promise (`await params`)
