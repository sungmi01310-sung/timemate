# 디자인 에셋 적용 기록 (2026-12-24)

원본: `TIMEMATE_Design_Assets` 패키지 49장 (AI 생성 시안, WebP). 패키지는 블루 리디자인 이전 코드(STEP 11) 기준이라 현재 컴포넌트에 다시 매핑했다.
이미지는 설명·장식·기본 이미지 용도이며, 사진 속 인물을 실제 회원이나 제공자로 표시하지 않는다.

## 1. 파일

- 위치: `frontend/public/images/timemate/` (패키지와 같은 구조, 49장 전부 복사)
- 민트(#34F5C6) 3D 그래픽 15장은 **블루로 색 보정한 사본**으로 바꿨다. 실사 사진은 그대로.
  - 방법: Next.js 에 포함된 sharp 로 픽셀을 읽어 색상 120~185°(민트)만 220°(브랜드 블루 #3867ed 계열)로 옮김. 경계 10° 는 부드럽게, 명도·채도 유지. 네이비·기존 하늘색 부분은 바꾸지 않음
  - 결과 확인: 보정한 15장 모두 민트 색상 픽셀 0.00%
  - 대상: `auth/time-exchange-orbit`, `timecoin/coin-exchange·coin-stack·coin-lock`, `community/hero·challenges-hero`, `main/cta-ribbons`, `system/success·retry`, `empty/chat·calendar·notifications·search·wallet·bookmark`
  - 원본은 다운로드 폴더에 그대로 둠

## 2. 적용한 곳

| 화면 | 이미지 | 방식 |
|---|---|---|
| 서비스 소개 `/onboarding` 사진 8칸 | main/hero-learning, talent/react-mentoring, talent/uiux-design, challenge/exercise, category/language, about/community, study/reading, challenge/daily-coding | 기존 사진 자리(`about/photos.ts`)에 연결. 사진마다 alt 를 실제 내용에 맞게 바꾸고 초점(object-position) 지정 |
| 재능·모임·챌린지·예약 이미지 (`TalentImage`) | 카테고리별 3~5장 후보 (category·talent·study·challenge·about 사진) | 업로드 이미지 → (없거나 깨지면) 카테고리 기본 사진 — 항목 id(seed)로 후보 중 하나를 골라 옆 카드와 겹치지 않게, 같은 항목은 어디서나 같은 사진 → (그것도 실패하면) 기존 아이콘. 업로드 사진은 덮어쓰지 않음, 기본 사진은 장식(alt="") |
| 모임 목록 `/community/groups` | community/groups-hero | `ListHero` 오른쪽 장식 배너 (태블릿 이상, 모바일 숨김) |
| 챌린지 목록 `/community/challenges` | community/challenges-hero (블루 보정) | 〃 |
| 채팅방 선택 전 `/chat` | empty/chat | `EmptyState illustration` |
| 재능 검색 결과 없음 | empty/search | 〃 |
| 알림 없음 `/notifications` | empty/notifications | 〃 |
| 캘린더 선택한 날 일정 없음 | empty/calendar | 〃 |
| 저장한 콘텐츠 없음 `/my/bookmarks` | empty/bookmark | 〃 |
| Time Coin 내역 없음 (`/my/coin`, `/my/coin/history`) | empty/wallet | 〃 (가입 시 초기 지급 내역이 있어 실제로는 거의 보이지 않음) |

`EmptyState` 의 `illustration` 은 선택 속성이다. 제목·설명·버튼은 텍스트 그대로이고, 일러스트를 불러오지 못하면 기존 아이콘으로 돌아간다. 좁은 목록(채팅방 목록 사이드바 등)은 아이콘만 쓴다.

## 3. 적용하지 않은 것과 이유

| 이미지 | 이유 |
|---|---|
| main/hero-learning (메인 히어로 배경) | 현재 메인 히어로는 흰 배경 + 코드로 그린 3D 시간 궤도(TimeOrbit). 어두운 사진 배경으로 바꾸면 승인된 리디자인이 바뀐다 → 소개 페이지 사진으로만 사용 |
| auth/time-exchange-orbit | 로그인 패널에 같은 역할의 TimeOrbit 이 있고, 이미지 배경(불투명 네이비)이 블루 그라데이션 면과 맞지 않음 |
| timecoin/coin-exchange·coin-stack·coin-lock | 지갑(WalletHero)·메인 코인 섹션에 코드 그래픽(CoinStack·CoinFlip)이 이미 있음. 불투명 네이비 배경이 블루 면과 겹침 |
| main/cta-ribbons | 하단 CTA(HomeCta 흰 배경, FinalCta 블루 그라데이션 + TimeOrbit)와 배경색이 맞지 않음 |
| community/hero | 커뮤니티 홈 히어로가 옅은 하늘 띠 + 바로가기 카드 구성. 어두운 배너가 들어갈 자리가 없음 |
| system/success·retry | 신청 완료 화면에 블루 그라데이션 체크 아이콘이 있고, 오류 화면은 빨간 경고 아이콘이 의미가 더 분명함 |
| 추가 사진(회의실 노트북) | 타사 로고·문구가 있어 로고 없는 부분만 잘라 둠(임시 폴더). 사용 권한 확인 전이라 적용하지 않음 |

위 파일들은 `public/images/timemate/` 에 그대로 있어 나중에 다른 자리에 쓸 수 있다.

## 4. 검증 (로컬 3100, 실제 브라우저 Chrome headless)

- 정적 이미지 49장 모두 HTTP 200
- 소개 8장·모임/챌린지 배너·재능 카드 기본 사진: 1440 / 820 / 390 px 에서 모두 로드 (naturalWidth > 0)
- 모바일(390)에서 목록 배너 숨김
- 깨진 업로드 URL → 카테고리 기본 사진으로 대체 (디자인 시스템 쇼케이스)
- 카테고리 사진까지 차단 → 아이콘 표시, 3초 동안 재요청 없음 (무한 재시도 없음)
- 빈 화면 일러스트 5곳 (채팅·저장·알림·캘린더·검색) 로드
- 브라우저 콘솔 오류 0
- 회귀: step8-browser 32/0, step7-browser 50/0, step13-fe 34/0, step12-e2e 80/0
- 프론트 tsc · eslint · next build 오류 0
- 지갑 내역 없음 일러스트는 신규 회원도 초기 지급 내역이 있어 화면에서 확인하지 못함 (코드만 적용)

기본 사진이 모두 똑같아 보인다는 의견에 따라 카테고리당 후보를 여러 장으로 늘렸다 (재능 목록 첫 화면 기준 서로 다른 사진 3종 이상 확인). 후보가 3장인 음악·운동은 카드가 많으면 반복될 수 있다. 실제 회원이 사진을 올리면 그 사진이 우선한다.

---

# STEP 18 — TIMEMATE_Blue_Assets 42장 반영

원본: `TIMEMATE_Blue_Assets.zip` (ASSET_MAP.json, CLAUDE_CODE_APPLY.md 기준). 경로: `frontend/public/images/timemate-blue/**` (webp, 히어로 1896×830, 나머지 760×504). 모든 이미지가 블루·화이트 톤이고 민트가 없음을 확인했다. 기존 `/images/timemate/` 파일은 지우지 않았다.

## 1. 페이지별 적용

| 화면 | 적용 | 방식 |
|---|---|---|
| 메인 히어로 | hero/hero-learning | 왼쪽 문구·오른쪽 큰 사진(비대칭), 왼쪽 마스크 페이드, 첫 화면만 eager |
| 메인 카테고리 | category/* 8장 | PC: 왼쪽 고정 사진이 hover/focus한 카테고리로 바뀜. 모바일: 행마다 썸네일 |
| 서비스 소개 히어로 | hero/hero-brand | CSS 구체·궤도 SVG 대신 사용, 가장자리 방사형 페이드 |
| 서비스 소개 본문 | about/*, talent/*, study/*, challenge/daily-study | 기존 사진 8장 교체 |
| 로그인·회원가입 | system/auth-orbit | 브랜드 패널의 TimeOrbit 대신 사용. 로그인 로직 변경 없음 |
| 재능 찾기 | about/learn-together | xl(1280px 이상)에서만 보이는 장식 사진 |
| 재능 카드 기본 사진 | category·talent·study·community 사진 | 업로드 사진 우선 → 카테고리 사진(블루 우선) → 아이콘 |
| 커뮤니티 홈 | community/hero | 바로가기 위 사진 (md 이상) |
| 스터디 모임 / 챌린지 목록 | study/language-club, challenge/daily-study | ListHero를 비대칭 사진 배너로 변경 |
| Time Coin | timecoin/coin-stack·coin-lock·coin-exchange | 내역 아래에 정책 안내 띠 "Time Coin은 이렇게 움직여요" (카드가 아닌 3단 목록) |
| 빈 화면 | empty/no-chat, no-schedule, no-results, system/notifications, timecoin/coin-stack | 채팅·캘린더·검색·알림·지갑 빈 화면 |

## 2. 적용하지 않은 것

- AI 그래픽 4장(semantic-search, mutual-matching, embedding, recommendation): AI 검색(STEP 17)이 아직 구현되지 않아서 없는 기능을 알리게 됨. STEP 17 완료 후 적용.
- 빈 화면 저장·완료·재시도 일러스트: 대응하는 새 이미지가 없어 기존 이미지 유지.
- 재능 카드(`TalentImage`)는 `<img>` 유지: 업로드 사진이 API 서버(4000)에서 오고 실패 시 대체 로직이 있어서. next/image로 바꾸려면 remotePatterns 설정 변경이 필요해 별도 승인 대상.
- 메인 Time Coin 섹션·마지막 CTA의 코드로 그린 그래픽(CoinFlip, TimeOrbit)은 유지.

## 3. 검증 (로컬 3100, Chrome headless, 1440/820/390)

- 비회원 8개 화면 + 회원 4개 화면: 깨진 이미지 0, 이미지 404 0, 콘솔 오류 0 (61/0, 수정 후 회원 화면 재실행 21/0)
- 프론트 tsc · eslint · next build 오류 0
- CLS: 메인·소개·로그인·코인·채팅 0~0.008. 재능 목록·커뮤니티·모임·챌린지·캘린더·알림의 PC/태블릿은 0.07~0.37로 측정됐다. 원인은 이미지가 아니라 목록 데이터가 늦게 도착해 푸터가 밀리는 것이다(layout-shift 출처: FOOTER). 이미지 반영 전부터 있던 문제로 보고 이번에는 고치지 않았다.
- 화면 검수 중 소개 히어로와 빈 화면 이미지 배경이 사각형으로 보이는 문제를 찾아 가장자리 마스크로 수정했다.
