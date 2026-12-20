/**
 * API 클라이언트.
 *
 * - NEXT_PUBLIC_API_URL : NestJS 서버 주소 (기본 http://localhost:4000/api)
 * - NEXT_PUBLIC_USE_MOCK: "false" 로 설정하면 mock 대신 실제 API를 호출한다. (재능·활동 등 도메인 데이터)
 *   ※ 인증(/auth, /members)은 STEP 5부터 항상 실제 API 를 사용한다.
 *
 * 인증 방식: HttpOnly 쿠키 (accessToken / refreshToken)
 * - 토큰은 JS 로 읽을 수 없으므로 localStorage 에 저장하지 않는다.
 * - 모든 요청에 credentials: "include" → 브라우저가 쿠키를 자동으로 함께 보낸다.
 * - 401 을 받으면 /auth/refresh 를 한 번만 호출(동시 요청은 같은 refresh 를 공유)하고 원래 요청을 재시도한다.
 */
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK !== "false";

/**
 * 서버가 저장한 업로드 상대 경로("/uploads/…")를 API 서버 주소로 바꾼다.
 * 프로필 이미지는 DB 에 상대 경로로 저장되어, 웹(3100)이 아니라 API 서버(4000)에서 제공된다. 그 외 값은 그대로 둔다.
 */
export const assetUrl = (src?: string | null) => (src?.startsWith("/uploads/") ? `${new URL(API_BASE_URL).origin}${src}` : (src ?? undefined));

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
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

let refreshing: Promise<boolean> | null = null;
let onSessionExpired: (() => void) | null = null;

/** 재발급까지 실패했을 때(세션 만료) 호출할 콜백 — authStore 가 등록 */
export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpired = handler;
}

/** refresh 요청은 동시에 하나만 (single-flight) */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${API_BASE_URL}/auth/refresh`, { method: "POST", credentials: "include" })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function toApiError(res: Response) {
  const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
  const message = Array.isArray(body?.message) ? body.message[0] : body?.message;
  return new ApiError(res.status, message ?? `요청에 실패했습니다. (${res.status})`);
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
    throw new ApiError(0, "서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }

  if (res.status === 401 && !retried && !NO_REFRESH.some((p) => path.startsWith(p))) {
    if (await refreshSession()) return apiFetch<T>(path, init, true);
    onSessionExpired?.();
  }

  if (!res.ok) throw await toApiError(res);
  return (await res.json()) as T;
}

/** mock 응답에 네트워크 지연을 흉내낸다 */
export const mockDelay = <T,>(value: T, ms = 250) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(structuredClone(value)), ms));
