# API_INTEGRATION_STATUS — API 연동 현황

작성: 2026-12-23 (디자인 리뉴얼 STEP 11)
조사 방법: 백엔드 컨트롤러 데코레이터와 프론트 `frontend/src/lib/api/*.ts` 호출을 대조하고, 실제 서버(포트 4000)에 대한 API 시나리오 테스트를 실행했다. 실행 결과는 `UI_QA_CHECKLIST.md` 7장에 있다.
비밀값(API Key, Secret, 비밀번호)은 이 문서에 적지 않는다. 환경변수는 **이름만** 적는다.

- 전역 prefix: `/api` (`backend/src/main.ts`). 업로드 이미지는 prefix 밖 `/uploads/*`
- Swagger: **`/api-docs`** (예: `http://localhost:4000/api-docs`, 응답 200 확인). 문서 설명이 아직 "STEP 5", 버전이 `0.5.0`으로 남아 있어 갱신이 필요하다 (`backend/src/config/swagger/swagger.config.ts`).

상태 구분: **완료** 실제 연동 완료 / **일부** 일부 연동 / **임시** 임시 데이터 사용 / **미연동** / **오류** 오류 발생 / **추가** 추가 개발 필요

## 1. 내부 API

| 도메인 | 주요 엔드포인트 | 프론트 호출 | 상태 | 비고 |
|---|---|---|---|---|
| health | `GET /health` | `lib/api/health.ts` | 완료 | |
| 회원·인증 | `/auth` register, login, refresh, logout, logout-others, me, check-email, check-nickname, password, withdrawal | `lib/api/auth.ts`, `client.ts` (401 → refresh 1회 공유 후 재시도) | 완료 | 이메일·비밀번호 로그인만. Access·Refresh 토큰은 HttpOnly 쿠키 |
| 비밀번호 재설정 | `/auth` forgot-password, reset-password/verify, reset-password | `/find-password`, `/reset-password` 화면 | **일부** | 토큰 발급·검증·1회 사용은 Redis로 완성. **메일을 보내지 않는다** — 개발 환경에서만 서버 로그에 링크 출력 (`auth.service.ts`). 메일 발송 서비스 필요 |
| 이메일 인증 | — | — | **미연동** | 가입 시 메일 인증 단계 없음. `check-email`은 중복 확인만 |
| 마이페이지·프로필·설정 | `/members/me` 본문, settings, profile, profile-image, talents, onboarding / `/members/me/dashboard`, activity-summary | `lib/api/auth.ts`, `my.ts` | 완료 | |
| 재능 | `/talents` 목록·상세·등록·수정·삭제·상태·이미지·찜·availability·regions | `lib/api/talents.ts` | 완료 | |
| 검색 | `GET /talents?q=&sort=&…` (별도 검색 컨트롤러 없음) | `lib/api/talents.ts`, `lib/search.ts` | 완료 | 추천 검색어는 아래 "남은 고정 데이터" 참고 |
| 예약·거래 | `/bookings` 생성, me/received/all, 상세, accept, reject, cancel, confirm, complete, dispute | `lib/api/bookings.ts` | 완료 | 분쟁 이후 운영자 처리 API는 **추가** 개발 필요 (화면은 "운영자 확인 후 처리" 안내) |
| 채팅 | `/chat` rooms, unread-count, rooms/by-booking, rooms/:id, messages, read + Socket.IO | `lib/api/chat.ts`, `store/chatStore.ts` | 완료 | 이미지 첨부 **미연동** (버튼 비활성 "준비 중") |
| Time Coin | `/wallet/me` 잔액, history, summary, statistics | `lib/api/wallet.ts`, `store/walletStore.ts` | 완료 | 잔액은 서버 값만 표시, 프론트에서 바꾸지 않음 |
| 커뮤니티 | `/community/posts` CRUD·related·edit·reviewable-trades, 후기, 이미지, 댓글, 좋아요, 북마크, 인기글, 신고 | `lib/api/community.ts` | 완료 | 팔로우 **미연동** (버튼 비활성 "준비 중") |
| 모임 | `/community/groups` 11개 + me/groups | `lib/community/groups.ts` | 완료 | |
| 챌린지 | `/community/challenges` 7개 + me/challenges | `lib/community/challenges.ts` | 완료 | 개발용 seed 챌린지는 화면에 "예시" 배지로 구분 |
| 알림 | `/notifications` 목록, unread-count, read-all, read, 삭제 / 알림 설정 | `lib/api/notifications.ts` | 완료 | 실시간은 Socket.IO `notification:*` |
| 통계 | `/statistics` public/summary, me/summary·trades·wallet·categories·community·activity | `lib/api/statistics.ts` | 완료 | |
| 캘린더 | `/calendar/me` 조회, personal-events CRUD | `lib/api/my.ts` | 완료 | |
| 이미지 업로드 | 재능·프로필·커뮤니티 이미지 업로드 | 각 API 모듈 | 완료 (로컬 디스크) | `backend/uploads`에 저장. 서버를 여러 대 쓰거나 EC2를 교체하면 파일이 사라질 수 있음 → S3 이전 **추가** |
| 홈 "최근 활동" | `/bookings/all` + `/chat/rooms` 조합 | `lib/api/activity.ts` | 완료 (**STEP 11 수정**) | 아래 참고 |

### 남은 고정 데이터와 STEP 11 조치

| 위치 | 발견 내용 | 조치 |
|---|---|---|
| 홈(로그인) "최근 활동" — `lib/api/activity.ts` | `.env.local`의 `NEXT_PUBLIC_USE_MOCK=true` 때문에 **가짜 거래·채팅 목록(mock 데이터)을 실제처럼 보여 주고 있었다.** mock을 끄면 없는 엔드포인트(`/me/activity`)를 불러 404가 났다 | **수정함.** 실제 API(`/bookings/all` ACTIVE + CONFIRMED, `/chat/rooms`)로 구성. 이제 `USE_MOCK` 값과 관계없이 실제 데이터만 표시. 항목을 누르면 거래 상세·채팅방으로 이동 |
| "인기 검색어" — `lib/api/talents.ts` `getPopularKeywords` | 운영자가 정한 고정 목록인데 재능 찾기 화면에 "인기 검색어"로 표시 (검증되지 않은 수치 표현) | **문구 수정**: "추천 검색어" (메인은 원래 "추천 검색어"). 실제 인기 검색어는 검색 로그 API가 생긴 뒤 교체 |
| `mocks/data.ts`, `mocks/talentDetails.ts` | 위 2곳 외에는 `/design-system` 쇼케이스에서만 사용, `talentDetails.ts`는 사용처 없음 | 유지 (서비스 화면 영향 없음). 정리 대상으로 기록 |
| `NEXT_PUBLIC_USE_MOCK` | 이제 서비스 화면에서 쓰는 곳이 없다 (쇼케이스 배지만) | 유지. 추후 변수 자체 정리 권장 |

## 2. 외부 API

| 항목 | 상태 | 근거 | 필요한 환경변수 (제안, 아직 코드에서 사용 안 함) |
|---|---|---|---|
| 카카오 로그인 | **미연동** | 로그인 화면 버튼 비활성 "준비 중", 설정 화면 "준비 중 · 미연동". 백엔드 전략은 local·jwt뿐, `AuthProvider` enum은 `LOCAL`만 | `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET`, `KAKAO_CALLBACK_URL` |
| 구글 로그인 | **미연동** | 위와 같음 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` |
| 네이버 로그인 | **미연동** | 화면에 버튼도 없음 | `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`, `NAVER_CALLBACK_URL` |
| 메일 발송 (비밀번호 재설정·이메일 인증) | **미연동** | 메일 라이브러리·SMTP 없음 | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` |
| 파일 저장소 (S3) | **미연동** | 로컬 디스크 저장 | `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` |
| 외부 AI API | **미연동** | 관련 패키지·코드 없음 | (기능 정의 후 결정) |
| 결제(PG) | **범위 제외** | Time Coin은 현금이 아닌 서비스 내부 포인트. 충전·출금 없음 | — |
| 웹 폰트 CDN | 사용 중 | Pretendard (jsDelivr) | — |

소셜 로그인을 붙일 때 DB의 `AuthProvider` enum 확장(스키마 변경)이 필요하다 → 별도 승인 대상.

## 3. 환경변수 (이름만)

| 위치 | 변수 | `.env.example` 포함 |
|---|---|---|
| backend | `PORT`, `WEB_ORIGIN`, `UPLOAD_DIR`, `PUBLIC_API_ORIGIN`, `NODE_ENV`, `COOKIE_SECURE` | 예 |
| backend | `DATABASE_URL` | 예 |
| backend | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ISSUER`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `JWT_REFRESH_SHORT_EXPIRES_IN` | 예 (예시값) |
| backend | `REDIS_URL`, `REFRESH_PREFIX`, `BLACKLIST_PREFIX` | 예 |
| backend | `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_SECONDS`, `PASSWORD_RESET_TTL` | 예 |
| backend (1회성 스크립트) | `SEED_CREATOR_EMAIL` | 아니오 (README에서 안내) |
| frontend | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_USE_MOCK`, `NEXT_PUBLIC_SOCKET_URL` | 예 (`SOCKET_URL`은 주석) |
| 루트 (docker compose) | `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_PORT`, `REDIS_PASSWORD`, `REDIS_PORT` | 예 |

## 4. 인프라 현황

| 항목 | 상태 |
|---|---|
| Docker Compose | MySQL 8 (호스트 3308), Redis 7 (호스트 6380) 두 서비스만. 백엔드·프론트 앱 컨테이너 없음 |
| Dockerfile | **없음** (추가 필요) |
| GitHub Actions | **없음** (`.github` 폴더 없음) |
| AWS EC2 배포 설정 | **없음** |
| Swagger | 있음 (`/api-docs`), 설명·버전 갱신 필요 |

기술 스택 목록의 Docker(앱 이미지)·GitHub Actions·AWS EC2는 아직 구성되지 않았다. 배포 단계에서 추가 개발이 필요하다.
