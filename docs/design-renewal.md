# 디자인 리뉴얼 — 서비스 소개 페이지 이미지 제작 목록

서비스 소개 페이지(`/onboarding`)에 들어갈 실사 사진 목록이다.

> 2026-12-24: 디자인 에셋 패키지 사진으로 8칸을 모두 채웠다 (`docs/DESIGN_ASSET_APPLY.md`). 아래 목록은 사진을 다시 만들 때의 참고용이다.

- 넣는 위치: `frontend/public/images/` 아래 아무 경로 — `frontend/src/components/about/photos.ts`의 `file`(public/images 기준 경로)과 `position`(초점)을 맞춘다.
- 파일을 넣고 프론트엔드를 다시 빌드하면 사진이 자동으로 나온다. 파일이 없으면 블루 그라데이션 그래픽이 대신 보이고, 없는 파일을 요청하지 않으므로 404도 생기지 않는다.
- 형식: WebP, 품질 80 안팎, 장당 400KB 이하
- 화면에 따라 잘려 보이므로 인물과 손은 가운데 60% 안에 둔다.

## 공통 톤 (모든 프롬프트 뒤에 붙인다)

> natural daylight, soft white and pale blue color palette, clean minimal background, candid documentary photo, real people of diverse ages, Korean urban setting, shallow depth of field, 35mm lens, no text, no logos, no watermark

피할 것: 민트·초록 계열 조명, 과한 보정, 카메라를 보며 포즈 잡은 스톡 사진 느낌, 화면 속 읽을 수 있는 글자.

## 목록

| # | 파일명 | 규격 (px) | 비율 | 배치 위치 | 프롬프트 |
|---|---|---|---|---|---|
| 1 | `philosophy-portrait.webp` | 1200×1500 | 4:5 | 02 Brand Philosophy, 제목 옆 세로 사진 | Two people sitting side by side at a bright wooden table, one explaining something on a laptop while the other laughs, warm and relaxed mentoring moment, white walls, large window light |
| 2 | `exchange-dev.webp` | 1200×1500 | 4:5 | 04 Talent Exchange, 개발 (왼쪽 큰 사진) | Two developers looking at code on a monitor together, one pointing at the screen, blue screen glow, evening office with soft light, focus on hands and screen, code not readable |
| 3 | `exchange-design.webp` | 1600×1200 | 4:3 | 04 Talent Exchange, 디자인 (오른쪽 가로 사진) | Designer and learner editing a design layout on a tablet with a stylus, overhead angle, pale blue sticky notes and paper sketches on a white desk |
| 4 | `exchange-sports.webp` | 1200×1200 | 1:1 | 04 Talent Exchange, 운동 (왼쪽 아래 정사각) | Running coach adjusting a runner's posture in a city park in the early morning, blue sky, motion feel, full body |
| 5 | `exchange-language.webp` | 1200×1600 | 3:4 | 04 Talent Exchange, 외국어 (오른쪽 아래 세로) | Two people practicing conversation in a foreign language at a bright cafe, laughing, a notebook and coffee on the table, window light |
| 6 | `community-board.webp` | 1200×1600 | 3:4 (세로로 길게 잘림) | 06 Community, 첫 번째 패널 "커뮤니티" | Small group of friends reading reviews on their phones and smiling, sitting on steps outdoors, soft daylight, phones' screens not readable |
| 7 | `community-group.webp` | 1200×1600 | 3:4 (세로로 길게 잘림) | 06 Community, 두 번째 패널 "스터디 모임" | Four people studying together around a table with laptops and books, warm discussion, top-down three-quarter angle, white room |
| 8 | `community-challenge.webp` | 1200×1600 | 3:4 (세로로 길게 잘림) | 06 Community, 세 번째 패널 "성장 챌린지" | Person taking a selfie after a morning run by the Han River, sunrise, sky blue tones, satisfied expression, athletic wear |

### 배치 참고

- 6~8번 패널은 PC에서 높이가 고정되고 마우스를 올리면 가로로 넓어진다. 좁을 때는 세로 띠처럼 보이므로 인물을 가운데 세로축에 둔다. 아래쪽 40%에는 흰 글자가 겹치니 너무 밝은 바닥은 피한다.
- 모든 사진은 스크롤하면 아래에서 위로 마스킹되며 나타나고, 마우스를 올리면 5% 확대된다. 가장자리에 중요한 요소를 두지 않는다.
