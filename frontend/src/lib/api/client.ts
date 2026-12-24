/**
 * API 클라이언트.
 *
 * - NEXT_PUBLIC_API_URL : NestJS 서버 주소 (기본 http://localhost:4000/api)
 * - NEXT_PUBLIC_USE_MOCK: STEP 12부터 서비스 화면은 값과 관계없이 항상 실제 API 를 쓴다.
 *   "true" 이면 /design-system 쇼케이스에 "MOCK" 배지만 표시한다 (기본 false).
 *
 * 인증 방식: HttpOnly 쿠키 (accessToken / refreshToken)
 * - 토큰은 JS 로 읽을 수 없으므로 localStorage 에 저장하지 않는다.
 * - 모든 요청에 credentials: "include" → 브라우저가 쿠키를 자동으로 함께 보낸다.
 * - 401 을 받으면 /auth/refresh 를 한 번만 호출(동시 요청은 같은 refresh 를 공유)하고 원래 요청을 재시도한다.
 */
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";

/**
 * 서버가 저장한 업로드 상대 경로("/uploads/…", STEP 16부터 "/api/files/{id}")를 API 서버 주소로 바꾼다.
 * 프로필 이미지는 DB 에 상대 경로로 저장되어, 웹(3100)이 아니라 API 서버(4000)에서 제공된다. 그 외 값은 그대로 둔다.
 */
export const assetUrl = (src?: string | null) =>
  src?.startsWith("/uploads/") || src?.startsWith("/api/files/") ? `${new URL(API_BASE_URL).origin}${src}` : (src ?? undefined);

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** 결제 API 오류 코드 (STEP 15, 예: INSUFFICIENT_BALANCE). 없으면 undefined */
    public code?: string,
    /** 같은 요청(같은 Idempotency-Key)으로 다시 보내도 되는 오류인지 */
    public retryable = false,
  ) {
    super(message);
  }
}

/** NestJS 성공 응답 형식 { success, message, data } */
export interface ApiResponse<T = undefined> {
  success: boolean;
  message: string;
  data: T;
}

/** 토큰 재발급을 시도하지 않는 경로 (로그인·재발급 자체 등) */
const NO_REFRESH = ["/auth/login", "/auth/refresh", "/auth/logout", "/auth/register", "/auth/forgot-password", "/auth/reset-password"];

let onSessionExpired: (() => void) | null = null;

/** 재발급까지 실패했을 때(세션 만료) 호출할 콜백 — authStore 가 등록 */
export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpired = handler;
}

/**
 * refresh 결과
 * - ok: 새 토큰 발급됨
 * - expired: 서버가 거절(401 등) → 정말 로그인 만료
 * - unreachable: 서버에 닿지 못함(네트워크 오류·5xx·429) → 로그인 만료로 보지 않는다 (로그아웃시키지 않음)
 */
export type RefreshResult = "ok" | "expired" | "unreachable";
let refreshing: Promise<RefreshResult> | null = null;

/** refresh 요청은 동시에 하나만 (single-flight) */
export function refreshSession(): Promise<RefreshResult> {
  refreshing ??= fetch(`${API_BASE_URL}/auth/refresh`, { method: "POST", credentials: "include" })
    .then((res): RefreshResult => (res.ok ? "ok" : res.status >= 500 || res.status === 429 ? "unreachable" : "expired"))
    .catch((): RefreshResult => "unreachable")
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** 상태 코드별 기본 안내 — 서버가 한국어 안내를 주지 않았을 때 쓴다 */
const STATUS_MESSAGE: Record<number, string> = {
  400: "입력한 내용을 다시 확인해 주세요.",
  401: "로그인이 필요해요. 다시 로그인해 주세요.",
  403: "이 작업을 할 권한이 없어요.",
  404: "요청한 정보를 찾을 수 없어요.",
  409: "이미 처리되었거나 다른 요청과 충돌했어요. 새로고침 후 다시 확인해 주세요.",
  413: "파일이 너무 커요.",
  429: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
};
const NETWORK_ERROR_MESSAGE = "서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.";
const SERVER_ERROR_MESSAGE = "일시적인 서버 오류가 발생했어요. 잠시 후 다시 시도해 주세요.";

/**
 * 서버 응답을 사용자에게 보여 줄 오류로 바꾼다.
 * - 5xx 는 서버 메시지를 쓰지 않는다 (내부 오류 내용이 화면에 나오지 않게)
 * - NestJS 기본 영어 문구("Forbidden resource", "Not Found" 등)는 상태 코드별 한국어 안내로 바꾼다
 * - 서버가 준 한국어 안내(예: "코인이 부족해요")는 그대로 보여 준다
 */
async function toApiError(res: Response) {
  const body = (await res.json().catch(() => null)) as { message?: string | string[]; code?: unknown; retryable?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code : undefined;
  const retryable = body?.retryable === true;
  // 5xx 는 서버 문구를 쓰지 않는다 — 결제 DATABASE_ERROR(503)는 코드만 받아 "결과 확인" 흐름에 쓴다
  if (res.status >= 500) return new ApiError(res.status, SERVER_ERROR_MESSAGE, code, retryable || res.status === 503);
  const raw = Array.isArray(body?.message) ? body.message[0] : body?.message;
  const korean = raw && /[가-힣]/.test(raw) ? raw : null;
  return new ApiError(res.status, korean ?? STATUS_MESSAGE[res.status] ?? `요청에 실패했어요. (${res.status})`, code, retryable);
}

export async function apiFetch<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      credentials: "include",
      // FormData(파일 업로드)는 브라우저가 boundary 를 포함한 Content-Type 을 직접 설정한다
      headers: init?.body instanceof FormData ? init.headers : { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR_MESSAGE);
  }

  if (res.status === 401 && !retried && !NO_REFRESH.some((p) => path.startsWith(p))) {
    const refreshed = await refreshSession();
    if (refreshed === "ok") return apiFetch<T>(path, init, true);
    // 서버에 닿지 못한 것은 로그인 만료가 아니다 → 로그아웃시키지 않고 연결 오류로 알린다
    if (refreshed === "unreachable") throw new ApiError(0, NETWORK_ERROR_MESSAGE);
    onSessionExpired?.();
  }

  if (!res.ok) throw await toApiError(res);
  return (await res.json()) as T;
}

/** mock 응답에 네트워크 지연을 흉내낸다 */
export const mockDelay = <T,>(value: T, ms = 250) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(structuredClone(value)), ms));
