/**
 * 서비스 소개 페이지 실사 이미지.
 *
 * file 은 frontend/public/images/ 기준 경로. page.tsx 가 빌드할 때 파일이 있는지 확인하고,
 * 없으면 브랜드 그래픽으로 대신 보여 준다 (없는 파일을 요청하지 않으므로 404 도 없다).
 * 사진은 디자인 에셋 패키지(TIMEMATE_Design_Assets)의 AI 생성 시안 — 실제 회원·제공자가 아니므로 설명용 장식으로만 쓴다.
 * position 은 object-position (인물이 한쪽에 있는 사진의 초점)
 */
export const ABOUT_PHOTOS = {
  philosophy: { file: "timemate/main/hero-learning.webp", alt: "노트북 앞에서 웃으며 이야기하는 두 사람", position: "100% 50%" },
  dev: { file: "timemate/talent/react-mentoring.webp", alt: "노트북 화면을 가리키며 코드를 설명하는 모습", position: "50% 50%" },
  design: { file: "timemate/talent/uiux-design.webp", alt: "태블릿에 앱 화면 시안을 그리는 모습", position: "50% 50%" },
  sports: { file: "timemate/challenge/exercise.webp", alt: "트랙에서 러닝화 끈을 묶는 모습", position: "70% 50%" },
  language: { file: "timemate/category/language.webp", alt: "책을 펴 두고 외국어로 대화를 연습하는 두 사람", position: "50% 50%" },
  community: { file: "timemate/about/community.webp", alt: "테이블에 모여 이야기하며 웃는 사람들", position: "50% 50%" },
  group: { file: "timemate/study/reading.webp", alt: "테이블에 둘러앉아 책을 읽으며 이야기하는 사람들", position: "50% 50%" },
  challenge: { file: "timemate/challenge/daily-coding.webp", alt: "노트북으로 매일 코딩 기록을 이어 가는 모습", position: "40% 50%" },
} as const;

export type AboutPhotoKey = keyof typeof ABOUT_PHOTOS;
/** 실제 파일이 있으면 경로, 없으면 null */
export type AboutPhotoSrc = Record<AboutPhotoKey, string | null>;
