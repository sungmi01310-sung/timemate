/**
 * TIMEMATE Blue & White 이미지 패키지 (public/images/timemate-blue, STEP 18)
 *
 * - 모두 AI 로 만든 예시 이미지다. 실제 회원·제공자·후기 사진이 아니므로
 *   브랜드 소개, 기능 안내, 이미지를 등록하지 않은 항목의 대체 이미지로만 쓴다.
 * - 정적 import → Next.js Image 가 원본 크기(레이아웃 이동 방지)와 흐린 미리보기를 자동으로 얻는다.
 * - 사진 안에 화면 문구를 넣지 않았다. 제목·설명·버튼은 모두 HTML 로 둔다.
 * - alt: 의미가 있는 사진은 구체적인 한국어, 장식은 빈 문자열(쓰는 쪽에서 결정).
 */
import type { StaticImageData } from "next/image";
import mainHero from "../../public/images/timemate-blue/main/hero-learning.webp";
import aboutHero from "../../public/images/timemate-blue/about/hero-brand.webp";
import aboutLearn from "../../public/images/timemate-blue/about/learn-together.webp";
import aboutCreative from "../../public/images/timemate-blue/about/creative-exchange.webp";
import aboutTimeSharing from "../../public/images/timemate-blue/about/time-sharing.webp";
import aboutConnection from "../../public/images/timemate-blue/about/community-connection.webp";
import authOrbit from "../../public/images/timemate-blue/auth/time-exchange-orbit.webp";
import catDev from "../../public/images/timemate-blue/category/dev.webp";
import catDesign from "../../public/images/timemate-blue/category/design.webp";
import catVideo from "../../public/images/timemate-blue/category/video.webp";
import catMusic from "../../public/images/timemate-blue/category/music.webp";
import catLanguage from "../../public/images/timemate-blue/category/language.webp";
import catHobby from "../../public/images/timemate-blue/category/hobby.webp";
import catSports from "../../public/images/timemate-blue/category/sports.webp";
import catEtc from "../../public/images/timemate-blue/category/etc.webp";
import communityHero from "../../public/images/timemate-blue/community/hero.webp";
import groupLanguage from "../../public/images/timemate-blue/study/language-club.webp";
import challengeDaily from "../../public/images/timemate-blue/challenge/daily-study.webp";
import coinStack from "../../public/images/timemate-blue/timecoin/coin-stack.webp";
import coinLock from "../../public/images/timemate-blue/timecoin/coin-lock.webp";
import coinExchange from "../../public/images/timemate-blue/timecoin/coin-exchange.webp";
import type { CategoryId } from "@/types";

export interface BrandImage {
  src: StaticImageData;
  alt: string;
}

export const BRAND = {
  mainHero: { src: mainHero, alt: "노트북 앞에 모여 웃으며 서로 배우는 사람들" },
  aboutHero: { src: aboutHero, alt: "" },
  aboutLearn: { src: aboutLearn, alt: "노트북 화면을 함께 보며 이야기하는 두 사람" },
  aboutCreative: { src: aboutCreative, alt: "스케치북을 펴 두고 아이디어를 나누는 두 사람" },
  aboutTimeSharing: { src: aboutTimeSharing, alt: "노트를 건네며 시간을 나누는 손" },
  aboutConnection: { src: aboutConnection, alt: "사무실에서 자료를 들고 이야기하는 세 사람" },
  authOrbit: { src: authOrbit, alt: "" },
  communityHero: { src: communityHero, alt: "노트북을 두고 둘러앉아 이야기하는 사람들" },
  groupHero: { src: groupLanguage, alt: "카페 테이블에 모여 외국어로 대화하는 모임" },
  challengeHero: { src: challengeDaily, alt: "학습 계획표에 체크하며 하루 목표를 기록하는 모습" },
  coinStack: { src: coinStack, alt: "" },
  coinLock: { src: coinLock, alt: "" },
  coinExchange: { src: coinExchange, alt: "" },
} satisfies Record<string, BrandImage>;

/** 분야 대표 사진 (메인 분야 목록) */
export const CATEGORY_PHOTO: Record<CategoryId, BrandImage> = {
  dev: { src: catDev, alt: "어두운 작업실에서 노트북으로 코딩하는 모습" },
  design: { src: catDesign, alt: "컬러 칩과 태블릿으로 디자인 작업을 하는 모습" },
  video: { src: catVideo, alt: "모니터 두 대로 영상을 편집하는 모습" },
  music: { src: catMusic, alt: "기타를 들고 악보를 보며 레슨하는 모습" },
  language: { src: catLanguage, alt: "카페에서 외국어 회화를 연습하는 두 사람" },
  hobby: { src: catHobby, alt: "물레 앞에서 도예를 배우는 모습" },
  sports: { src: catSports, alt: "운동 코치에게 스트레칭 자세를 배우는 모습" },
  etc: { src: catEtc, alt: "핸드드립 커피 내리는 법을 알려 주는 모습" },
};
