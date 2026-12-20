/**
 * Time Coin 지갑 API — NestJS WalletController 와 연동 (STEP 8)
 *
 *   GET /api/wallet/me             내 지갑 (사용 가능·잠금·누적)
 *   GET /api/wallet/me/history     코인 내역 (원장)  ?type=earn|spend|lock|refund|grant&from&to&page&pageSize
 *   GET /api/wallet/me/summary     이번 달 적립·사용, 누적 제공·이용 시간, 진행 중 거래 수
 *   GET /api/wallet/me/statistics  날짜별 적립·사용  ?range=7d|30d|90d
 *
 * 모두 "조회"만 한다. 잔액을 바꾸는 API 는 없다 — 코인은 거래 확정·취소·정산 때 서버가 같은 트랜잭션에서만 바꾼다.
 * 회원은 로그인 쿠키(JWT)로 서버가 판단하므로 회원 ID 를 보내지 않는다.
 */
import type { BookingStatus } from "@/lib/booking/policy";
import { apiFetch, type ApiResponse } from "./client";

export interface ApiWallet {
  memberId: number;
  nickname: string;
  availableBalance: number;
  lockedBalance: number;
  totalBalance: number;
  totalEarned: number;
  totalSpent: number;
  updatedAt: string;
}

export type LedgerType = "INITIAL_GRANT" | "LOCK" | "REFUND" | "SETTLE_SPEND" | "SETTLE_EARN" | "WITHDRAWAL_FORFEIT";
export type LedgerFilter = "earn" | "spend" | "lock" | "refund" | "grant";

export interface LedgerEntry {
  id: number;
  type: LedgerType;
  availableDelta: number;
  lockedDelta: number;
  availableBalanceAfter: number;
  lockedBalanceAfter: number;
  description: string;
  bookingId: number | null;
  talentTitle: string | null;
  bookingStatus: BookingStatus | null;
  counterpart: { id: number; nickname: string } | null;
  createdAt: string;
}

export interface LedgerPage {
  items: LedgerEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface WalletSummary {
  month: string;
  monthEarned: number;
  monthSpent: number;
  providedMinutes: number;
  usedMinutes: number;
  activeTrades: number;
}

export type StatisticsRange = "7d" | "30d" | "90d";

export interface WalletStatistics {
  range: StatisticsRange;
  from: string;
  to: string;
  totalEarned: number;
  totalSpent: number;
  points: { date: string; earned: number; spent: number }[];
}

export interface HistoryParams {
  type?: LedgerFilter;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

const get = async <T>(path: string) => (await apiFetch<ApiResponse<T>>(path)).data;

export const walletApi = {
  me: () => get<ApiWallet>("/wallet/me"),
  history: (params: HistoryParams = {}) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") sp.set(k, String(v));
    return get<LedgerPage>(`/wallet/me/history${sp.size ? `?${sp}` : ""}`);
  },
  summary: () => get<WalletSummary>("/wallet/me/summary"),
  statistics: (range: StatisticsRange) => get<WalletStatistics>(`/wallet/me/statistics?range=${range}`),
};

/** 원장 항목 표시 정보 */
export const LEDGER_META: Record<LedgerType, { label: string; tone: "accent" | "neutral" | "navy" | "info" | "success" }> = {
  INITIAL_GRANT: { label: "초기 지급", tone: "success" },
  LOCK: { label: "LOCK", tone: "navy" },
  REFUND: { label: "반환", tone: "info" },
  SETTLE_SPEND: { label: "사용", tone: "neutral" },
  SETTLE_EARN: { label: "적립", tone: "accent" },
  WITHDRAWAL_FORFEIT: { label: "탈퇴 소멸", tone: "neutral" },
};

export const LEDGER_FILTERS: { value: LedgerFilter | ""; label: string }[] = [
  { value: "", label: "전체" },
  { value: "earn", label: "적립" },
  { value: "spend", label: "사용" },
  { value: "lock", label: "LOCK" },
  { value: "refund", label: "반환" },
  { value: "grant", label: "초기 지급" },
];
