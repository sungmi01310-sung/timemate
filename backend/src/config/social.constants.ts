/** 소셜 로그인 상수 (STEP 13) */

export const SOCIAL_PROVIDERS = ['kakao', 'naver', 'google'] as const;
export type SocialProviderKey = (typeof SOCIAL_PROVIDERS)[number];

/** 로그인 요청 1건의 유효 시간 — 공급자 화면에서 로그인·동의하는 데 충분한 10분 */
export const OAUTH_STATE_TTL = 600;
/** 신규 가입 정보 입력 대기 시간 — 15분 안에 약관 동의·닉네임 입력을 마쳐야 한다 */
export const SOCIAL_SIGNUP_TTL = 900;

/**
 * 브라우저 확인용 쿠키 — 로그인을 시작한 브라우저와 콜백을 받은 브라우저가 같은지 확인한다.
 * (state 만 쓰면, 공격자가 자기 계정으로 받은 콜백 URL 을 피해자에게 열게 해 공격자 계정으로 로그인시키는 "로그인 CSRF"가 가능)
 */
export const OAUTH_BINDING_COOKIE = 'tm_oauth';
/** 신규 소셜 가입 대기 티켓 쿠키 (URL 에 싣지 않는다) */
export const SOCIAL_SIGNUP_COOKIE = 'tm_social_signup';
/** 두 쿠키 모두 인증 API 에만 전송 */
export const SOCIAL_COOKIE_PATH = '/api/auth';

/** 외부 공급자 HTTP 요청 제한 시간 */
export const PROVIDER_TIMEOUT_MS = 8000;

/** 프론트로 돌려보낼 때 쓰는 오류 코드 (화면 문구는 프론트가 정한다) */
export type SocialErrorCode =
  | 'cancelled' // 사용자가 로그인·동의를 취소
  | 'state' // state 없음·만료·재사용·다른 브라우저
  | 'provider' // 토큰 교환·사용자 정보 조회 실패, ID Token 검증 실패
  | 'not_configured' // 서버에 해당 공급자 설정이 없음
  | 'account_unavailable' // 정지·탈퇴 계정
  | 'linked_to_other' // 이 소셜 계정이 이미 다른 TIMEMATE 계정에 연결됨
  | 'provider_already_linked' // 내 계정에 같은 공급자의 다른 계정이 이미 연결됨
  | 'login_required' // 계정 연결은 로그인한 상태에서만
  | 'rate_limited';

export const SOCIAL_LABEL: Record<SocialProviderKey, string> = {
  kakao: '카카오',
  naver: '네이버',
  google: 'Google',
};
