import type { CategoryId, User } from "@/types";
import { API_BASE_URL, apiFetch, type ApiResponse } from "./client";
import { uploadFile, type UploadOptions } from "./upload";

/**
 * [API] 인증 · 회원 — NestJS /api/auth/*, /api/members/*
 * 백엔드 응답 DTO(MemberResponse)와 1:1 로 맞춘 타입
 */
export interface Member {
  id: number;
  /** 소셜 가입 회원은 이메일이 없을 수 있다 (STEP 13) */
  memberEmail: string | null;
  memberName: string;
  memberNickname: string;
  memberProfile: string | null;
  memberIntroduction: string | null;
  memberRole: "USER" | "ADMIN";
  memberStatus: "ACTIVE" | "SUSPENDED" | "WITHDRAWN";
  marketingAgreed: boolean;
  onboardingCompleted: boolean;
  interests: CategoryId[];
  offerCategories: CategoryId[];
  skills: string[];
  offerIntroduction: string | null;
  /** STEP 10 — 배우고 싶은 재능 · 지역 · 선호 진행 방식 */
  learnCategories: CategoryId[];
  region: string | null;
  meetingPreference: MeetingPreference | null;
  memberCreatedAt: string;
  /** STEP 16 — 이메일 인증 여부 (미인증이어도 이용 제한 없음, 거래 안내 메일만 받지 않는다) */
  emailVerified: boolean;
}

export type MeetingPreference = "ONLINE" | "OFFLINE" | "BOTH";

/** PATCH /members/me/profile — 보낸 값으로 전체 교체 */
export interface ProfileInput {
  memberNickname: string;
  memberIntroduction: string;
  offerIntroduction: string;
  interests: CategoryId[];
  offerCategories: CategoryId[];
  learnCategories: CategoryId[];
  skills: string[];
  region: string;
  meetingPreference: MeetingPreference | null;
}

/** 기존 화면들이 사용하는 User 형태로 변환 (평점·후기는 거래 API 연동 전이므로 0) */
export const memberToUser = (m: Member): User => ({
  id: String(m.id),
  email: m.memberEmail,
  nickname: m.memberNickname,
  avatarUrl: m.memberProfile ?? undefined,
  bio: m.memberIntroduction ?? "",
  interests: m.interests,
  skills: m.skills,
  rating: 0,
  reviewCount: 0,
  region: m.region ?? undefined,
  joinedAt: m.memberCreatedAt,
});

export interface RegisterInput {
  memberEmail: string;
  memberPassword: string;
  memberPasswordConfirm: string;
  memberName: string;
  memberNickname: string;
  memberIntroduction?: string;
  agreeTerms: boolean;
  agreePrivacy: boolean;
  agreeMarketing: boolean;
}

export interface OnboardingInput {
  interests: CategoryId[];
  offerCategories: CategoryId[];
  skills: string[];
  offerIntroduction: string;
}

const post = <T,>(path: string, body?: unknown) =>
  apiFetch<ApiResponse<T>>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const authApi = {
  register: (input: RegisterInput) => post<Member>("/auth/register", input),
  login: (memberEmail: string, memberPassword: string, rememberMe: boolean) =>
    post<Member>("/auth/login", { memberEmail, memberPassword, rememberMe }),
  logout: () => post("/auth/logout"),
  me: () => apiFetch<ApiResponse<Member>>("/auth/me"),
  checkEmail: (memberEmail: string) =>
    apiFetch<ApiResponse<{ available: boolean }>>(`/auth/check-email?memberEmail=${encodeURIComponent(memberEmail)}`),
  checkNickname: (memberNickname: string) =>
    apiFetch<ApiResponse<{ available: boolean }>>(`/auth/check-nickname?memberNickname=${encodeURIComponent(memberNickname)}`),
  forgotPassword: (memberEmail: string) => post("/auth/forgot-password", { memberEmail }),
  verifyResetToken: (token: string) =>
    apiFetch<ApiResponse<{ valid: boolean }>>(`/auth/reset-password/verify?token=${encodeURIComponent(token)}`),
  /** 인증 메일 (재)발송 — 로그인 필요. 60초에 한 번, 1시간 5번까지 */
  requestEmailVerification: () => post<{ alreadyVerified: boolean; cooldownSeconds: number }>("/auth/email-verification"),
  /** 메일 링크의 일회용 토큰으로 인증 — 로그인 불필요 */
  confirmEmailVerification: (token: string) => post("/auth/email-verification/confirm", { token }),
  resetPassword: (token: string, newPassword: string, newPasswordConfirm: string) =>
    post("/auth/reset-password", { token, newPassword, newPasswordConfirm }),
  /** 비밀번호 변경 — 성공하면 다른 기기는 모두 로그아웃, 이 기기는 새 쿠키로 유지 */
  changePassword: (currentPassword: string, newPassword: string, newPasswordConfirm: string) =>
    apiFetch<ApiResponse<null>>("/auth/password", { method: "PATCH", body: JSON.stringify({ currentPassword, newPassword, newPasswordConfirm }) }),
  logoutOthers: () => post("/auth/logout-others"),
  withdrawalPreview: () => apiFetch<ApiResponse<WithdrawalPreview>>("/auth/withdrawal"),
  withdraw: (confirmText: string, password?: string) => post("/auth/withdrawal", { confirmText, ...(password ? { password } : {}) }),
};

export type ProfileVisibility = "PUBLIC" | "MEMBERS" | "PRIVATE";
/** 알림 수신 설정 (STEP 11 — 6개 항목). 계정 보안 알림은 끌 수 없어 항목이 없다 */
export interface NotificationPreferences {
  booking: boolean;
  coin: boolean;
  chat: boolean;
  community: boolean;
  challenge: boolean;
  reminder: boolean;
}
export interface MemberSettings {
  memberEmail: string | null;
  memberName: string;
  hasPassword: boolean;
  profileVisibility: ProfileVisibility;
  notificationPreferences: NotificationPreferences;
  marketingAgreed: boolean;
  activeSessions: number;
  joinedAt: string;
}
export interface WithdrawalPreview {
  canWithdraw: boolean;
  blockers: { code: "OPEN_TRADES" | "LOCKED_COINS" | "OWNED_GROUPS"; count: number; message: string }[];
  forfeitCoins: number;
  requiresPassword: boolean;
}
export type SettingsInput = Partial<Pick<MemberSettings, "profileVisibility" | "marketingAgreed">> & {
  /** 보낸 항목만 바뀐다 */
  notificationPreferences?: Partial<NotificationPreferences>;
};

export const memberApi = {
  updateBasic: (input: { memberName: string }) => apiFetch<ApiResponse<Member>>("/members/me", { method: "PATCH", body: JSON.stringify(input) }),
  settings: () => apiFetch<ApiResponse<MemberSettings>>("/members/me/settings"),
  updateSettings: (input: SettingsInput) => apiFetch<ApiResponse<MemberSettings>>("/members/me/settings", { method: "PATCH", body: JSON.stringify(input) }),
  updateProfile: (input: ProfileInput) => apiFetch<ApiResponse<Member>>("/members/me/profile", { method: "PATCH", body: JSON.stringify(input) }),
  /** multipart/form-data, 필드명 image (JPG·PNG·WEBP, 5MB) */
  /** 저장소에 직접 올린 뒤(uploadFile) fileId 만 연결한다 */
  uploadProfileImage: async (file: File, opts?: UploadOptions) => {
    const uploaded = await uploadFile("PROFILE", file, opts);
    return apiFetch<ApiResponse<Member>>("/members/me/profile-image", { method: "PUT", body: JSON.stringify({ fileId: uploaded.id }) });
  },
  removeProfileImage: () => apiFetch<ApiResponse<Member>>("/members/me/profile-image", { method: "DELETE" }),
  saveOnboarding: (input: OnboardingInput) =>
    apiFetch<ApiResponse<Member>>("/members/me/onboarding", { method: "PATCH", body: JSON.stringify(input) }),
};

/* ── 소셜 로그인 (STEP 13) ───────────────────────────
 * OAuth 는 서버가 처리한다: 브라우저는 백엔드 시작 주소로 "이동"만 하고(fetch 아님),
 * 공급자 인증·코드 교환·토큰 발급은 모두 백엔드에서 끝난 뒤 HttpOnly 쿠키로만 로그인된다.
 * 프론트에는 Client Secret·외부 토큰·JWT 가 오지 않는다.
 */
export const SOCIAL_PROVIDERS = ["kakao", "naver", "google"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];
export const SOCIAL_LABEL: Record<SocialProvider, string> = { kakao: "카카오", naver: "네이버", google: "Google" };
export const LOGIN_METHOD_LABEL: Record<string, string> = { LOCAL: "이메일", KAKAO: "카카오", NAVER: "네이버", GOOGLE: "Google" };

export type SocialProviderStatus = Record<SocialProvider, boolean>;
export interface SocialPending {
  provider: SocialProvider;
  suggestedNickname: string;
  maskedEmail: string | null;
  emailConflict: boolean;
  expiresAt: string;
}
export interface SocialAccountItem {
  provider: SocialProvider;
  connected: boolean;
  linkedAt: string | null;
  available: boolean;
}
export interface SocialAccounts {
  hasPassword: boolean;
  memberEmail: string | null;
  currentLoginMethod: string;
  loginMethodCount: number;
  accounts: SocialAccountItem[];
}
export interface SocialSignupInput {
  memberNickname: string;
  agreeTerms: boolean;
  agreePrivacy: boolean;
  agreeMarketing: boolean;
}

/** 백엔드 OAuth 시작 주소 — 쿼리에는 모드·돌아갈 경로·로그인 유지 여부만 담는다 (토큰 없음) */
export function socialStartUrl(provider: SocialProvider, opts: { mode?: "login" | "link"; next?: string; remember?: boolean } = {}) {
  const q = new URLSearchParams({ mode: opts.mode ?? "login" });
  if (opts.next && opts.next !== "/") q.set("next", opts.next);
  if (opts.remember !== undefined) q.set("remember", opts.remember ? "1" : "0");
  return `${API_BASE_URL}/auth/${provider}?${q}`;
}

export const socialApi = {
  providers: () => apiFetch<ApiResponse<SocialProviderStatus>>("/auth/social/providers"),
  /** 가입 대기 정보 — 티켓은 HttpOnly 쿠키(tm_social_signup)로만 오가므로 JS 는 값을 모른다 */
  pending: () => apiFetch<ApiResponse<SocialPending>>("/auth/social/pending"),
  signup: (input: SocialSignupInput) => post<Member>("/auth/social/signup", input),
  /** 같은 이메일의 기존 계정으로 로그인한 뒤, 가입 대기 중인 소셜 계정을 그 계정에 연결 */
  linkPending: () => post<SocialAccounts>("/auth/social/link-pending"),
  cancelPending: () => apiFetch<ApiResponse<null>>("/auth/social/pending", { method: "DELETE" }),
  accounts: () => apiFetch<ApiResponse<SocialAccounts>>("/auth/social-accounts"),
  unlink: (provider: SocialProvider) => apiFetch<ApiResponse<SocialAccounts>>(`/auth/social-accounts/${provider}`, { method: "DELETE" }),
};

/** 백엔드가 콜백 실패 시 붙여 보내는 ?social_error= 코드 → 화면 문구 */
export function socialErrorMessage(code: string | null, provider: string | null) {
  const label = SOCIAL_LABEL[provider as SocialProvider] ?? "소셜";
  switch (code) {
    case "cancelled":
      return `${label} 로그인을 취소했거나 필수 항목에 동의하지 않았어요. 다시 시도하려면 버튼을 눌러 주세요.`;
    case "state":
      return "로그인 요청이 만료되었거나 올바르지 않아요. 처음부터 다시 시도해 주세요.";
    case "provider":
      return `${label}에서 인증 정보를 받아오지 못했어요. 잠시 후 다시 시도해 주세요.`;
    case "not_configured":
      return `${label} 로그인은 아직 서버에 설정되지 않았어요. 이메일로 로그인해 주세요.`;
    case "account_unavailable":
      return "이용이 제한되었거나 탈퇴한 계정이에요. 고객센터로 문의해 주세요.";
    case "linked_to_other":
      return `이 ${label} 계정은 이미 다른 TIMEMATE 계정에 연결되어 있어요.`;
    case "provider_already_linked":
      return `이미 다른 ${label} 계정이 연결되어 있어요. 기존 연결을 해제한 뒤 다시 시도해 주세요.`;
    case "login_required":
      return "계정 연결은 로그인한 상태에서만 할 수 있어요. 로그인 후 다시 시도해 주세요.";
    case "rate_limited":
      return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
    default:
      return code ? "소셜 로그인 중 문제가 발생했어요. 다시 시도해 주세요." : "";
  }
}
