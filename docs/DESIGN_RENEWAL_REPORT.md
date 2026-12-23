# DESIGN_RENEWAL_REPORT — 디자인 리뉴얼 결과

작성: 2026-12-23
범위: 디자인 리뉴얼 STEP 1~11 (프론트엔드 화면). 백엔드 비즈니스 로직과 DB 스키마는 바꾸지 않았다.
커밋: STEP 1~10과 통합 1차 정리는 `d6a31fe`. STEP 11 최종 검수 변경은 아직 커밋하지 않았다 (아래 3장).

## 1. 디자인 시스템

### 1-1. 최종 브랜드 컬러 → 토큰 (`frontend/src/app/globals.css`)

| 역할 | 값 | 토큰 |
|---|---|---|
| Primary | #3867ED | `--color-brand`, `--color-point` (`bg-point`, `text-point`), 흰 배경 위 글자는 `--color-point-strong` #2A51CC (대비 AA) |
| Secondary | #60B8F2 | `--color-brand-light`, `--color-sub` |
| Text | #17191D | `--color-fg`, `--color-ink`, `--color-navy` (기본 버튼·강조 면) |
| Background | #FFFFFF | `--color-surface` |
| Sub Background | #F4F5F7 | `--color-bg`, `--color-gray-100` |
| Border | #E5E7EB | `--color-border`, `--color-gray-300` |

- 예전 이름(navy·point·sub)은 그대로 두고 값만 새 팔레트로 바꿔 화면이 깨지지 않게 했다.
- `--color-secondary`(#3A4352 슬레이트)는 이름은 같지만 Secondary 브랜드색이 아니라 보조 텍스트·아이콘용이다. 혼동을 막으려면 추후 이름을 `slate`로 바꾸는 것을 권장한다.
- **민트 제거**: 소스 전체 색상 검사 결과 민트·청록은 파비콘에만 남아 있었고, STEP 11에서 교체했다. 남은 초록 #1A7F4B는 "성공" 상태색이다.

### 1-2. 공통 유틸리티·컴포넌트

| 이름 | 용도 |
|---|---|
| `text-page-title` (**STEP 11 신규**) | 모든 서비스 페이지 h1 크기 (clamp 28→36px). 여러 파일에 복사돼 있던 클래스 묶음을 하나로 모음 (현재 20개 파일 23곳에서 사용) |
| `bg-tab-active` | 선택된 탭·칩 (#3867ED → #5CAAD8) |
| `bg-pastel` | 이미지가 없을 때 대표 이미지 자리 |
| `bg-sky-tint` | 옅은 하늘색 띠·안내 박스 |
| `text-brand-gradient`, `bg-brand-gradient` | 브랜드 페이지 강조 (서비스 페이지에서는 사용 최소화) |
| `page-container`, `focus-ring` | 콘텐츠 최대 너비, 포커스 링 |
| `TradeProgress`, `CoinLockBadge` | 거래 진행 단계와 코인 잠금 상태 (채팅 패널·거래 상세 공용) |
| `TalentTile`, `FeedPost`, `ListHero`, `WalletHero` | 페이지 전용 카드·머리말 |

### 1-3. 규칙

- **버튼**: 핵심 전환 버튼(가입, 신청, 거래 완료)은 `accent` 파랑, 그 밖의 주요 버튼은 `primary` 남색, 보조 버튼은 `outline`·`secondary` 회색. 크기는 공용 Button의 sm·md·lg 3단계를 쓴다.
- **선택 상태**: 탭·칩은 그라데이션(`bg-tab-active`), 메뉴는 연한 파랑(`bg-point-soft` + `text-point-strong`). PC 사이드바·모바일 메뉴·커뮤니티 메뉴 모두 같다 (STEP 11에서 모바일 메뉴의 남색 선택 상태를 맞춤).
- **비활성**: 공용 Button·Input의 disabled 스타일을 쓴다. 미연동 기능 버튼은 비활성 + "준비 중" 문구를 함께 표시한다.
- **포커스**: `focus-ring` (블루 2px). 체크박스는 STEP 4에서 블루 링으로 맞췄다.
- **로딩·빈 상태·오류**: 공용 `Skeleton`·`LoadingRegion`·`EmptyState`·`ErrorState`를 쓴다.
- **브랜드 페이지와 서비스 페이지 구분**: 메인·서비스 소개·인증 브랜드 패널은 큰 비주얼과 영문 소제목을 쓰고, 기능 화면은 장식 없이 `text-page-title` 제목과 콘텐츠를 우선한다.

## 2. 페이지별 결과 (STEP 1~10)

| STEP | 페이지 | 결과 | 주요 파일 |
|---|---|---|---|
| 1 | 메인 | 브랜드 스토리, 카테고리 인덱스, 재능 탐색 카드, Time Coin 섹션(CoinFlip), 커뮤니티 에디토리얼, CTA로 재구성. 예전 섹션 6개 삭제 (공개 통계 섹션 포함 — 검증되지 않은 수치 제거) | `components/home/*` (BrandStory, CategoryIndex, TalentDiscovery, TimeCoinSection, CoinFlip, TimeOrbit, CommunityEditorial, HomeCta, motion 신규 / BottomCta, CategorySection, CoinSection, HowItWorks, PublicStats, TalentSection 삭제) |
| 2 | 서비스 소개 | 철학, 재능 교환 흐름, 코인 여정, 커뮤니티 패널, 마지막 CTA. 실사 사진 8장 자리 (파일 없으면 그래픽) | `components/about/*`, `app/(main)/onboarding/page.tsx`, `docs/design-renewal.md` |
| 3 | 재능 찾기·상세 | 하늘 띠 검색, 카테고리 탭, 정렬 텍스트 탭, 필터 바텀시트, 테두리 없는 타일 카드 / 상세 21:9 대표 이미지, 섹션 바로가기, 신청 카드 | `TalentSearchPage`, `FilterPanel`, `TalentTile`, `TalentDetailPage`, `ApplyCard`, `DetailSchedule` |
| 4 | 로그인·회원가입 | 블루 브랜드 패널(TimeOrbit), 큰 제목, 소셜 로그인 버튼 "준비 중", 가입 4단계 표시 | `components/auth/*` |
| 5 | 재능 신청 | 4단계 흐름, 실제 일정 달력, 코인 확인(필요·현재·확정 후), 신청 요약 사이드, 완료 화면 | `components/talents/apply/ApplyFlow.tsx` |
| 6 | 실시간 채팅 | 방 목록 선택 표시, 연결 상태 문구, 말풍선, 시스템 메시지 아이콘, 거래 패널(진행 단계·코인 잠금) | `components/chat/*`, `components/bookings/TradeProgress.tsx` |
| 7 | Time Coin·거래 | 블루 지갑 카드(WalletHero), 원장 유형별 아이콘, 거래 상세 타임라인, 확정 모달 안내 | `components/coin/*`, `components/bookings/*` |
| 8 | 커뮤니티·모임·챌린지 | 매거진형 피드, 정렬 탭, 4:3 카드, 상세 21:9 이미지, 모집 현황 막대 | `components/community/*` |
| 9 | 마이페이지 | 블루 프로필 카드 사이드바, 메뉴 묶음, 대시보드 우선순위 배치, 소셜 계정 연결 "준비 중" | `components/layout/Sidebar.tsx`, `components/my/*`, `lib/nav.ts` |
| 10 | 알림·통계 | 알림 종류별 아이콘 색, 읽음 구분, 날짜 그룹 / 통계 지표 카드, SVG 차트 블루 계열, 배지 | `components/notification/*`, `components/domain/NotificationItem.tsx`, `components/stats/*` |

함께 고친 버그: 로그아웃 직후 세션 만료 처리로 `/login?next=…`로 이동하던 문제 (`store/authStore.ts`, `store/chatStore.ts`).

## 3. STEP 11 통합 검수 변경 (미커밋)

### 3-1. 1차 정리 (`d6a31fe`에 포함)

- 메뉴·탭 제목 통일: "거래 관리", "활동 통계"
- 브랜드 404 페이지 `app/not-found.tsx`
- 준비 중 화면의 "STEP N에서 구현될 예정" 개발 문구 제거
- 모임·챌린지 만들기 흰 바탕·큰 제목, 재능 등록 제목 크기
- 이미지 없는 카드 파스텔 배경 (거래 관리·상세, 내 재능, 재능 등록 미리보기)

### 3-2. 최종 검수 (이번 변경)

| 구분 | 변경 | 파일 |
|---|---|---|
| 가짜 데이터 제거 | 홈 "최근 활동"이 mock 거래·채팅을 보여 주던 문제 → 실제 API로 교체, 항목별 상세 링크 | `lib/api/activity.ts`, `components/home/RecentActivity.tsx` |
| 검증 안 된 표현 | 고정 목록을 "인기 검색어"로 부르던 것 → "추천 검색어" | `components/talents/TalentSearchPage.tsx`, `lib/api/talents.ts` |
| 민트 제거 | 파비콘 민트·청록 → 블루 팔레트 | `app/icon.svg` |
| 디자인 토큰 | 페이지 제목 유틸 `text-page-title` 추가, 복사된 클래스 20곳 교체 (지금은 20개 파일 23곳에서 사용) | `app/globals.css` 외 |
| AI 느낌 제거 | 서비스 화면의 영문 소제목 제거 (Notifications, Growth Report, Wallet, My Workspace, New Story, New Group, New Challenge, Community, Growth Challenge, Study · Group, Welcome back, STEP 01~03). 브랜드 페이지는 유지 | NotificationCenter, StatsPage, CoinDashboard, Dashboard, WritePostPage, groups/new, challenges/new, CommunityHome, ListHero, Group/ChallengeListPage, LoginForm, SignupFlow |
| 반복 대형 배너 | 모임·챌린지 목록 머리말을 커뮤니티 홈과 같은 대형 배너 → 일반 페이지 제목 크기로 | `components/community/ListHero.tsx` |
| 장식 과다 | 대시보드의 흐린 파스텔 원 장식, 닉네임 그라데이션 글자 제거 | `components/my/Dashboard.tsx` |
| 선택 상태 통일 | 모바일 메뉴 선택 항목 남색 채움 → 연한 파랑 (사이드바와 같음) | `components/layout/MobileMenu.tsx` |
| 오류 페이지 | 화면 오류 시 Next 기본 영어 화면 대신 "화면을 불러오지 못했어요" + 다시 시도 | `app/error.tsx` (신규) |
| 문서 | 이 문서와 QA·API·이미지·핵심 기능 문서 5종 | `docs/*.md` |

## 4. 남은 디자인 과제

- 이용약관·개인정보처리방침·고객센터는 "준비 중" 화면이다. 회원가입에서 약관 동의를 받으므로 서비스 공개 전에 실제 문서가 필요하다.
- 서비스 소개 실사 사진 8장 미제작 (`IMAGE_ASSET_REQUEST.md`)
- `--color-secondary` 토큰 이름 정리 (Secondary 브랜드색과 혼동)
- 첨부 이미지가 있는 커뮤니티 대표 글 카드는 테스트 계정에 데이터가 없어 화면 확인을 못 했다
- `/design-system` 쇼케이스는 개발용 페이지라 검수 대상에서 뺐다 (mock 데이터 사용)
