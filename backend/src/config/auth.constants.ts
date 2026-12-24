/** 인증 관련 상수 — 프론트(frontend/src/lib/auth/policy.ts)와 정책을 맞춘다 */

export const ACCESS_TOKEN_COOKIE = 'accessToken';
export const REFRESH_TOKEN_COOKIE = 'refreshToken';

/** Refresh Token 쿠키는 인증 API 에만 전송되도록 경로를 제한한다 */
export const REFRESH_COOKIE_PATH = '/api/auth';

/** 비밀번호 정책: 8~64자, 영문 1개 이상 + 숫자 1개 이상 */
export const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d)[\x21-\x7E]{8,64}$/;
export const PASSWORD_POLICY_MESSAGE = '비밀번호는 8~64자이며 영문과 숫자를 모두 포함해야 합니다. (공백 제외)';

/** 닉네임: 2~20자, 한글·영문·숫자·밑줄 */
export const NICKNAME_REGEX = /^[가-힣A-Za-z0-9_]{2,20}$/;

/**
 * 현재 약관 버전.
 * ⚠️ 운영용으로 확정된 약관이 아니다 (임시 문구). 확정 시 버전을 올리고 재동의 정책을 정한다.
 */
export const TERMS_VERSION = 'draft-2026-12';

/** 로그인 실패 시 계정 존재 여부를 드러내지 않는 공통 메시지 */
export const INVALID_CREDENTIALS_MESSAGE = '이메일 또는 비밀번호가 올바르지 않습니다.';

/** STEP 16 이메일 인증 — 일회성 링크 (토큰 원문은 메일에만, Redis 에는 SHA-256 해시) */
export const EMAIL_VERIFY = {
  /** 기본 30분 (환경변수 EMAIL_TOKEN_EXPIRES_IN 초) */
  ttlSeconds: 1800,
  /** 재발송 간격 */
  resendCooldownSeconds: 60,
  /** 시간당 최대 발송 */
  maxPerHour: 5,
} as const;
