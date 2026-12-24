/**
 * 서비스 소개 페이지 실사 이미지.
 *
 * file 은 frontend/public/images/ 기준 경로. page.tsx 가 빌드할 때 파일이 있는지 확인하고,
 * 없으면 브랜드 그래픽으로 대신 보여 준다 (없는 파일을 요청하지 않으므로 404 도 없다).
 * 사진은 Blue & White 이미지 패키지(STEP 18, timemate-blue)의 AI 생성 예시 — 실제 회원·제공자가 아니므로 설명용 장식으로만 쓴다.
 * position 은 object-position (인물이 한쪽에 있는 사진의 초점)
 */
export const ABOUT_PHOTOS = {
  philosophy: { file: "timemate-blue/about/time-sharing.webp", alt: "노트를 건네며 시간을 나누는 손", position: "55% 50%" },
  dev: { file: "timemate-blue/talent/react-lesson.webp", alt: "노트북 화면의 코드를 가리키며 설명하는 모습", position: "50% 50%" },
  design: { file: "timemate-blue/talent/ui-design.webp", alt: "태블릿에 앱 화면 시안을 그리는 모습", position: "40% 50%" },
  sports: { file: "timemate-blue/study/running-club.webp", alt: "강변을 함께 달리는 러닝 모임", position: "50% 50%" },
  language: { file: "timemate-blue/talent/english-conversation.webp", alt: "노트를 들고 영어 회화를 연습하는 두 사람", position: "60% 50%" },
  community: { file: "timemate-blue/about/community-connection.webp", alt: "자료를 들고 모여 이야기하는 세 사람", position: "50% 50%" },
  group: { file: "timemate-blue/study/language-club.webp", alt: "카페 테이블에 모여 외국어로 대화하는 모임", position: "50% 50%" },
  challenge: { file: "timemate-blue/challenge/daily-study.webp", alt: "학습 계획표에 체크하며 하루 목표를 기록하는 모습", position: "40% 50%" },
} as const;

export type AboutPhotoKey = keyof typeof ABOUT_PHOTOS;
/** 실제 파일이 있으면 경로, 없으면 null */
export type AboutPhotoSrc = Record<AboutPhotoKey, string | null>;
