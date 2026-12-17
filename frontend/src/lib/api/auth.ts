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
  memberCreatedAt: string;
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
};

export const memberApi = {
  saveOnboarding: (input: OnboardingInput) =>
    apiFetch<ApiResponse<Member>>("/members/me/onboarding", { method: "PATCH", body: JSON.stringify(input) }),
};
