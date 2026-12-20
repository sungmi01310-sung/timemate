import type { CategoryId, User } from "@/types";
import { apiFetch, type ApiResponse } from "./client";

/**
 * [API] 인증 · 회원 — NestJS /api/auth/*, /api/members/*
 * 백엔드 응답 DTO(MemberResponse)와 1:1 로 맞춘 타입
 */
export interface Member {
  id: number;
  memberEmail: string;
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
  memberEmail: string;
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
  uploadProfileImage: (file: File) => {
    const form = new FormData();
    form.append("image", file);
    return apiFetch<ApiResponse<Member>>("/members/me/profile-image", { method: "PUT", body: form });
  },
  removeProfileImage: () => apiFetch<ApiResponse<Member>>("/members/me/profile-image", { method: "DELETE" }),
  saveOnboarding: (input: OnboardingInput) =>
    apiFetch<ApiResponse<Member>>("/members/me/onboarding", { method: "PATCH", body: JSON.stringify(input) }),
};
