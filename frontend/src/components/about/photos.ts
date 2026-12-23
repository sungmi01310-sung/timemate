/**
 * 서비스 소개 페이지 실사 이미지 자리.
 *
 * 파일을 frontend/public/images/about/ 에 아래 이름으로 넣고 다시 빌드하면 자동으로 사진이 나온다.
 * (page.tsx 가 빌드할 때 파일이 있는지 확인한다. 없으면 브랜드 그래픽으로 대신 보여 주고,
 *  없는 파일을 요청하지 않으므로 404 오류도 생기지 않는다.)
 * 이미지 제작 프롬프트는 docs/design-renewal.md 에 정리했다.
 */
export const ABOUT_PHOTOS = {
  philosophy: { file: "philosophy-portrait.webp", alt: "노트북 앞에서 웃으며 이야기하는 두 사람" },
  dev: { file: "exchange-dev.webp", alt: "모니터 앞에서 코드를 함께 보며 설명하는 모습" },
  design: { file: "exchange-design.webp", alt: "태블릿으로 디자인 시안을 함께 수정하는 모습" },
  sports: { file: "exchange-sports.webp", alt: "공원에서 러닝 자세를 알려 주는 모습" },
  language: { file: "exchange-language.webp", alt: "카페에서 외국어로 대화를 연습하는 두 사람" },
  community: { file: "community-board.webp", alt: "휴대폰으로 서로의 후기를 읽으며 웃는 사람들" },
  group: { file: "community-group.webp", alt: "테이블에 둘러앉아 스터디를 하는 사람들" },
  challenge: { file: "community-challenge.webp", alt: "아침 러닝을 마치고 인증 사진을 찍는 사람" },
} as const;

export type AboutPhotoKey = keyof typeof ABOUT_PHOTOS;
/** 실제 파일이 있으면 경로, 없으면 null */
export type AboutPhotoSrc = Record<AboutPhotoKey, string | null>;
