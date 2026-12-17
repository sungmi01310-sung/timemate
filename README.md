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
| 후기·평점 | 없음 — 화면에 "후기 없음" 표시 (가짜 평점 없음) | STEP 9 |
| 인기 검색 키워드 | [MOCK] `lib/api/talents.ts` | `/api/search/keywords/popular` |
| 최근 활동 (거래·예약·채팅) | [MOCK] `lib/api/activity.ts` | STEP 6~8: `GET /api/me/activity` |
| 관심(하트) 재능 | [MOCK] `store/likeStore.ts` (localStorage) | `POST/DELETE /api/talents/:id/like`, `GET /api/me/likes` |
| 커뮤니티·알림 | [MOCK] `mocks/data.ts` | STEP 9, 11 |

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

## Next.js 16 주의사항

- `cacheComponents` 활성화 상태 → 렌더 중 `Date.now()`/`new Date()` 금지 (`useNow`, `RelativeTime` 사용)
- 동적 라우트에서 `usePathname` 은 `PathnameBoundary`(Suspense) 안에서만 사용
- `params` 는 Promise (`await params`)
