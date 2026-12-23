# IMAGE_ASSET_REQUEST — 이미지·브랜드 리소스 검수와 제작 요청

작성: 2026-12-23 (디자인 리뉴얼 STEP 11)

## 1. 현재 이미지 현황 (검수 결과)

| 구분 | 현재 상태 | 형식 | 판정 |
|---|---|---|---|
| 로고 (헤더·푸터·인증 화면·404) | `components/brand/Logo.tsx` — 코드로 그린 SVG, 블루 팔레트(#2347C2·#3867ED·#4A7BF2·#60B8F2·#8FD6F8) | SVG 코드 | 정상 |
| 파비콘 | `app/icon.svg` — **STEP 11에서 민트(#05C2B4)·청록(#04B4D8) → 블루 팔레트로 교체** | SVG | 정상 (수정함) |
| 원본 로고 파일 | `docs/brand/timemate-logo-mark.svg`, `timemate-logo-original.png`(1774×887) — 예전 민트·청록 색 그대로 | SVG / PNG | **교체 필요** (아래 3-C) |
| 메인 브랜드 비주얼 | `components/home/TimeOrbit.tsx`, `CoinFlip.tsx` — 코드로 그린 3D 느낌 SVG·CSS | 코드 | 정상, 이미지 불필요 |
| 서비스 소개 실사 사진 | `components/about/photos.ts` 8장 자리 — **파일 없음**, 블루 그라데이션 그래픽으로 대신 표시 | WebP 예정 | **제작 필요** (아래 3-A) |
| 로그인·회원가입 그래픽 | `components/auth/AuthBrandPanel.tsx` — TimeOrbit + 그라데이션 | 코드 | 정상 |
| Time Coin 오브젝트 | `components/coin/WalletHero.tsx`(CoinStack), `home/CoinFlip.tsx` | SVG 코드 | 정상 |
| 재능 카테고리 이미지 | 없음 — 파스텔 그라데이션 + 카테고리 아이콘(lucide)으로 표시 | 코드 | 선택 제작 (3-B) |
| 재능·커뮤니티·모임·챌린지 대표 이미지 | 회원이 업로드 → 백엔드 `backend/uploads/{talents,community,profiles}` 저장, `/uploads/*`로 제공 | JPG/PNG/WebP (5MB 이하) | 정상 (없으면 파스텔 폴백) |
| 빈 상태·알림·시스템 이미지 | lucide 아이콘 + 원형 배경 | 아이콘 | 정상, 이미지 불필요 |
| 소셜 공유 이미지 (OG) | **없음** | — | 제작 권장 (3-D) |
| 홈 화면 추가 아이콘 (apple-touch-icon) | **없음** | — | 제작 권장 (3-E) |

### 검사 항목별 결과

- **깨진 이미지·잘못된 경로**: 브라우저 전수 검사(40개 화면 × 8개 너비)에서 콘솔 오류 0건. 서비스 소개 사진은 빌드할 때 파일이 있는지 확인하고 없는 파일은 요청하지 않으므로 404가 생기지 않는다. 업로드 이미지는 불러오기에 실패하면 `TalentImage`가 파스텔 배경과 아이콘으로 바꿔 보여 준다.
- **저해상도**: 저장소 안의 래스터 이미지는 `docs/brand/timemate-logo-original.png` 한 장뿐이며 1774×887로 충분하다. 회원 업로드 이미지는 해상도를 검사하지 않는다 (5MB·형식만 검사) → 고도화 항목.
- **외부 이미지 의존성**: 외부 이미지 URL 없음. **외부 의존은 폰트 1건** — Pretendard를 jsDelivr CDN에서 불러온다 (`app/layout.tsx`). CDN 장애 시 시스템 폰트로 대체된다. 운영 전에는 폰트 파일을 프로젝트에 넣고 `next/font/local`(Next 기본 기능, 추가 라이브러리 없음)로 바꾸는 것을 권장한다.
- **이미지 최적화**: 업로드 이미지는 `<img loading="lazy">`로 표시하고 `next/image`를 쓰지 않는다 (백엔드 origin 이미지). 썸네일 리사이즈가 없어 원본 크기를 그대로 받는다 → 고도화 항목 (서버 리사이즈 또는 next/image remotePatterns).
- **민트 색**: 프론트 소스 전체 검사 결과 민트·청록 계열 색은 파비콘 1건이었고 교체했다. 남은 초록 #1A7F4B는 "성공" 상태색(의미 색)이다.

## 2. 공통 규칙

- 형식: 사진 WebP(품질 80 안팎, 장당 400KB 이하), 아이콘·로고 SVG 또는 PNG(투명)
- 톤: 흰색·옅은 하늘색 중심, 자연광. **민트·초록 계열 조명 금지**
- 공통 프롬프트 꼬리말 (사진에 모두 붙인다):
  > natural daylight, soft white and pale blue color palette, clean minimal background, candid documentary photo, real people of diverse ages, Korean urban setting, shallow depth of field, 35mm lens, no text, no logos, no watermark
- 피할 것: 카메라를 보며 포즈 잡은 스톡 사진, 화면 속 읽을 수 있는 글자, 실제 브랜드 로고, 실존 인물

## 3. 제작 요청 목록

### 3-A. 서비스 소개 실사 사진 — 8장 (필수)

- 사용 페이지: `/onboarding` (서비스 소개)
- 저장 경로: `frontend/public/images/about/` (폴더 새로 만들기) — 넣고 다시 빌드하면 자동 적용, 코드 수정 불필요
- 배경 투명: 아니오

| # | 파일명 | 해상도 | 비율 | 배치 위치 | 프롬프트 (꼬리말 별도) |
|---|---|---|---|---|---|
| 1 | `philosophy-portrait.webp` | 1200×1500 | 4:5 | 02 Brand Philosophy, 제목 옆 세로 | Two people sitting side by side at a bright wooden table, one explaining something on a laptop while the other laughs, warm and relaxed mentoring moment, white walls, large window light |
| 2 | `exchange-dev.webp` | 1200×1500 | 4:5 | 04 Talent Exchange, 개발 (왼쪽 큰 사진) | Two developers looking at code on a monitor together, one pointing at the screen, blue screen glow, evening office with soft light, focus on hands and screen, code not readable |
| 3 | `exchange-design.webp` | 1600×1200 | 4:3 | 04 Talent Exchange, 디자인 (오른쪽 가로) | Designer and learner editing a design layout on a tablet with a stylus, overhead angle, pale blue sticky notes and paper sketches on a white desk |
| 4 | `exchange-sports.webp` | 1200×1200 | 1:1 | 04 Talent Exchange, 운동 (왼쪽 아래) | Running coach adjusting a runner's posture in a city park in the early morning, blue sky, motion feel, full body |
| 5 | `exchange-language.webp` | 1200×1600 | 3:4 | 04 Talent Exchange, 외국어 (오른쪽 아래) | Two people practicing conversation in a foreign language at a bright cafe, laughing, a notebook and coffee on the table, window light |
| 6 | `community-board.webp` | 1200×1600 | 3:4 | 06 Community 패널 1 "커뮤니티" | Small group of friends reading reviews on their phones and smiling, sitting on steps outdoors, soft daylight, phones' screens not readable |
| 7 | `community-group.webp` | 1200×1600 | 3:4 | 06 Community 패널 2 "스터디 모임" | Four people studying together around a table with laptops and books, warm discussion, top-down three-quarter angle, white room |
| 8 | `community-challenge.webp` | 1200×1600 | 3:4 | 06 Community 패널 3 "성장 챌린지" | Person taking a selfie after a morning run by the Han River, sunrise, sky blue tones, satisfied expression, athletic wear |

배치 주의: 6~8번은 세로 띠처럼 잘려 보이므로 인물을 가운데 세로축에 두고, 아래 40%에는 흰 글자가 겹친다. 모든 사진은 가장자리가 잘릴 수 있어 중요한 요소를 가운데 60% 안에 둔다. (상세: `docs/design-renewal.md`)

### 3-B. 재능 카테고리 기본 썸네일 — 8장 (선택)

- 사용 페이지: 재능 찾기 카드, 재능 상세, 거래 관리·상세, 내 재능, 모임·챌린지 카드 (대표 이미지가 없을 때)
- 저장 경로: `frontend/public/images/category/`
- 해상도 1600×1200, 비율 4:3, 배경 투명 아니오
- **적용하려면 `components/domain/TalentImage.tsx`의 폴백을 바꾸는 코드 수정이 필요하다** (지금은 파스텔 그라데이션 + 아이콘). 이미지가 준비되면 별도로 진행한다.

| 파일명 | 카테고리 | 프롬프트 (꼬리말: "soft 3D clay illustration, white background with pale blue (#EAF6FE) gradient, brand blue #3867ED accents, centered object, generous empty space, no text") |
|---|---|---|
| `dev.webp` | 개발 | A laptop with abstract code brackets floating above it |
| `design.webp` | 디자인 | A tablet with a stylus and overlapping color swatches |
| `video.webp` | 영상 | A small camera with a play button and film frames |
| `music.webp` | 음악 | Headphones and a few floating music notes |
| `language.webp` | 외국어 | Two speech bubbles overlapping with abstract letters |
| `hobby.webp` | 취미 | A paint brush, yarn ball and small plant together |
| `sports.webp` | 운동 | Running shoes and a stopwatch |
| `etc.webp` | 기타 | A light bulb inside an interlocking circular arrow |

(파일명은 코드의 카테고리 id를 그대로 쓴다. 적용 전에 `types/index.ts`의 `CATEGORIES` id와 일치하는지 다시 확인한다.)

### 3-C. 원본 로고 블루 버전 — 2개 (필수)

- 사용처: 문서·발표 자료·외부 공유용 원본 (서비스 화면은 이미 코드 로고를 쓴다)
- 저장 경로: `docs/brand/`
- `timemate-logo-mark-blue.svg` — 벡터, 배경 투명. `components/brand/Logo.tsx`의 path와 그라데이션 값을 그대로 옮기면 된다 (제작 프롬프트 불필요)
- `timemate-logo-blue.png` — 1774×887, 배경 투명, 심볼 + 워드마크 "TimeMate"
- 예전 민트 원본(`timemate-logo-mark.svg`, `timemate-logo-original.png`)은 지우지 않고 보관한다.

### 3-D. 소셜 공유 이미지 (Open Graph) — 1장 (권장)

- 사용처: 카카오톡·SNS 링크 미리보기
- 파일: `frontend/src/app/opengraph-image.png` (Next 파일 규칙 — 넣으면 자동 적용)
- 해상도 1200×630, 비율 1.91:1, 배경 투명 아니오
- 구성: 흰 배경 왼쪽에 로고 + "당신의 시간이, 누군가의 가능성이 됩니다." / 오른쪽에 블루 그라데이션(#2347C2→#3867ED→#5AA6F0) 원형 시계 오브젝트
- 프롬프트: "Minimal brand banner, white background, on the right a glossy sphere-shaped clock with orbiting light ring in blue gradient (#2347C2 to #5AA6F0), soft shadow, lots of empty space on the left for text, no text, no logo"
  (글자와 로고는 생성 후 디자인 툴에서 직접 얹는다)

### 3-E. 홈 화면 추가 아이콘 — 1장 (권장)

- 파일: `frontend/src/app/apple-icon.png` (Next 파일 규칙)
- 해상도 180×180, 배경 흰색(투명 아님 — iOS가 투명을 검게 채움), 가운데에 로고 심볼만 (여백 20%)
- 파비콘 SVG(`app/icon.svg`)를 그대로 내보내면 된다 (제작 프롬프트 불필요)

## 4. 제작하지 않는 것 (코드로 충분)

메인 비주얼, Time Coin 오브젝트, 로그인·회원가입 그래픽, 빈 상태·알림·시스템 아이콘은 SVG 코드와 lucide 아이콘으로 그리고 있으며 블루 팔레트가 적용돼 있다. 별도 이미지가 필요하지 않다.
