/** 회원 프로필 정책 (STEP 10) */
export const PROFILE_IMAGE_DIR = 'profiles';
export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_LIMITS = {
  headline: 100, // 한 줄 소개 (memberIntroduction)
  about: 500, // 자기소개 (offerIntroduction)
  region: 50,
  categories: 8,
  skills: 10,
} as const;
