/**
 * 인증 입력 정책 — 백엔드(backend/src/config/auth.constants.ts)와 같은 규칙.
 * 프론트 검증은 "빠른 안내"용이고, 최종 검증은 항상 백엔드 DTO 에서 한 번 더 한다.
 */

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d)[\x21-\x7E]{8,64}$/;
export const NICKNAME_REGEX = /^[가-힣A-Za-z0-9_]{2,20}$/;

/** 비밀번호 조건 체크리스트 (입력 중 실시간 표시) */
export const passwordRules = (pw: string) => [
  { label: "8자 이상", ok: pw.length >= 8 && pw.length <= 64 },
  { label: "영문 포함", ok: /[A-Za-z]/.test(pw) },
  { label: "숫자 포함", ok: /\d/.test(pw) },
  { label: "공백 없음", ok: pw.length > 0 && /^[\x21-\x7E]*$/.test(pw) },
];

export const validateEmail = (email: string) => {
  if (!email.trim()) return "이메일을 입력해 주세요.";
  if (!EMAIL_REGEX.test(email.trim())) return "올바른 이메일 형식이 아닙니다.";
  return "";
};

export const validatePassword = (pw: string) => {
  if (!pw) return "비밀번호를 입력해 주세요.";
  if (!PASSWORD_REGEX.test(pw)) return "8자 이상, 영문과 숫자를 모두 포함해 주세요.";
  return "";
};

export const validatePasswordConfirm = (pw: string, confirm: string) => {
  if (!confirm) return "비밀번호를 한 번 더 입력해 주세요.";
  if (pw !== confirm) return "비밀번호가 일치하지 않습니다.";
  return "";
};

export const validateNickname = (nickname: string) => {
  if (!nickname.trim()) return "닉네임을 입력해 주세요.";
  if (!NICKNAME_REGEX.test(nickname.trim())) return "2~20자의 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있어요.";
  return "";
};

/** 로그인 후 돌아갈 경로 — 외부 주소로의 이동(오픈 리다이렉트) 차단 */
export function safeNextPath(next: string | null | undefined, fallback = "/") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  // /signup/social 은 예외 — 같은 이메일 계정으로 로그인한 뒤 소셜 계정 연결 화면으로 돌아와야 한다 (STEP 13)
  if (/^\/(login|signup(?!\/social)|find-password|reset-password)(\/|\?|$)/.test(next)) return fallback;
  return next;
}

/** 현재 주소의 쿼리 파라미터 (cacheComponents 환경에서 Suspense 없이 클라이언트에서만 읽기) */
export const readSearchParam = (key: string) =>
  typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get(key);
