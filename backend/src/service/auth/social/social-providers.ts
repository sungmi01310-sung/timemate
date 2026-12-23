import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthProvider } from '@prisma/client';
import {
  PROVIDER_TIMEOUT_MS,
  type SocialProviderKey,
} from '../../../config/social.constants.js';
import { GoogleIdTokenVerifier } from './google-id-token.verifier.js';

/**
 * 소셜 공급자에서 받아 온 "우리가 쓰는 최소한의 정보"
 * - email 은 공급자가 **인증했다고 알려 준 경우에만** 채운다 (아니면 null)
 * - 외부 Access Token 은 사용자 정보 조회에만 쓰고 저장하지 않는다
 */
export interface SocialProfile {
  provider: AuthProvider;
  providerId: string;
  email: string | null;
  name: string | null;
  nickname: string | null;
}

/** 로그인 요청 1건마다 만드는 값 (Redis 에 보관했다가 콜백에서 꺼낸다) */
export interface AuthorizeParams {
  state: string;
  codeChallenge?: string; // PKCE (지원 공급자만)
  nonce?: string; // OpenID Connect (Google)
}
export interface ExchangeParams {
  code: string;
  state: string;
  codeVerifier?: string;
  nonce?: string;
}

/** 공급자가 거절·오류를 돌려줌 (토큰 교환 실패, 사용자 정보 조회 실패, ID Token 검증 실패) */
export class SocialProviderError extends Error {}

export interface SocialProviderClient {
  readonly key: SocialProviderKey;
  readonly provider: AuthProvider;
  readonly usesPkce: boolean;
  readonly usesNonce: boolean;
  configured(): boolean;
  authorizeUrl(p: AuthorizeParams): string;
  fetchProfile(p: ExchangeParams): Promise<SocialProfile>;
}

interface ProviderEnv {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
}

const clip = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const lowerEmail = (v: unknown) =>
  typeof v === 'string' && v.includes('@') && v.length <= 191
    ? v.trim().toLowerCase()
    : null;

abstract class BaseProvider implements SocialProviderClient {
  abstract readonly key: SocialProviderKey;
  abstract readonly provider: AuthProvider;
  readonly usesPkce: boolean = false;
  readonly usesNonce: boolean = false;
  protected readonly logger = new Logger('SocialProvider');

  constructor(
    protected readonly env: ProviderEnv,
    protected readonly fetchImpl: typeof fetch,
  ) {}

  configured() {
    // 카카오는 Client Secret 이 선택 사항 (콘솔에서 "사용함"으로 켠 경우에만 필요)
    return Boolean(
      this.env.clientId &&
      this.env.callbackUrl &&
      (this.key === 'kakao' || this.env.clientSecret),
    );
  }

  abstract authorizeUrl(p: AuthorizeParams): string;
  abstract fetchProfile(p: ExchangeParams): Promise<SocialProfile>;

  /** 외부 HTTP 호출 — 시간 제한, 실패 시 공급자 오류로 통일 (토큰 값은 로그에 남기지 않는다) */
  protected async call<T>(
    label: string,
    url: string,
    init: RequestInit,
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
    } catch (e) {
      this.logger.warn(`${this.key} ${label} 연결 실패: ${(e as Error).name}`);
      throw new SocialProviderError(`${label} 연결 실패`);
    }
    const body = (await res.json().catch(() => null)) as
      (T & { error?: string; error_description?: string }) | null;
    if (!res.ok || !body || body.error) {
      this.logger.warn(
        `${this.key} ${label} 실패: HTTP ${res.status} ${body?.error ?? ''}`,
      );
      throw new SocialProviderError(`${label} 실패`);
    }
    return body;
  }

  protected form(data: Record<string, string | undefined>) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(data)) if (v) p.set(k, v);
    return p;
  }
}

/**
 * 카카오 로그인 (REST API, OAuth 2.0 Authorization Code)
 * 동의 항목은 카카오 개발자 콘솔에서 설정한다: 닉네임(필수 권장), 카카오계정 이메일(선택 — 비즈 앱에서만 받을 수 있음)
 */
class KakaoProvider extends BaseProvider {
  readonly key = 'kakao' as const;
  readonly provider = AuthProvider.KAKAO;

  authorizeUrl(p: AuthorizeParams) {
    const q = this.form({
      response_type: 'code',
      client_id: this.env.clientId,
      redirect_uri: this.env.callbackUrl,
      state: p.state,
    });
    return `https://kauth.kakao.com/oauth/authorize?${q}`;
  }

  async fetchProfile(p: ExchangeParams): Promise<SocialProfile> {
    const token = await this.call<{ access_token: string }>(
      '토큰 교환',
      'https://kauth.kakao.com/oauth/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
        },
        body: this.form({
          grant_type: 'authorization_code',
          client_id: this.env.clientId,
          client_secret: this.env.clientSecret,
          redirect_uri: this.env.callbackUrl,
          code: p.code,
        }),
      },
    );
    const me = await this.call<{
      id?: number | string;
      kakao_account?: {
        email?: string;
        is_email_valid?: boolean;
        is_email_verified?: boolean;
        name?: string;
        profile?: { nickname?: string };
      };
    }>('사용자 정보 조회', 'https://kapi.kakao.com/v2/user/me', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (me.id === undefined || me.id === null)
      throw new SocialProviderError('카카오 사용자 ID 없음');
    const acc = me.kakao_account ?? {};
    const verified =
      acc.is_email_valid === true && acc.is_email_verified === true;
    return {
      provider: this.provider,
      providerId: String(me.id),
      email: verified ? lowerEmail(acc.email) : null,
      name: clip(acc.name, 50),
      nickname: clip(acc.profile?.nickname, 30),
    };
  }
}

/**
 * 네이버 로그인 (OAuth 2.0)
 * 네이버는 이메일 인증 여부를 알려 주지 않으므로 이메일을 계정 정보로 쓰지 않는다 (email = null)
 * → 필요한 최소 항목: 회원 고유 식별자(id), 별명(선택)
 */
class NaverProvider extends BaseProvider {
  readonly key = 'naver' as const;
  readonly provider = AuthProvider.NAVER;

  authorizeUrl(p: AuthorizeParams) {
    const q = this.form({
      response_type: 'code',
      client_id: this.env.clientId,
      redirect_uri: this.env.callbackUrl,
      state: p.state,
    });
    return `https://nid.naver.com/oauth2.0/authorize?${q}`;
  }

  async fetchProfile(p: ExchangeParams): Promise<SocialProfile> {
    const token = await this.call<{ access_token: string }>(
      '토큰 교환',
      'https://nid.naver.com/oauth2.0/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
        },
        body: this.form({
          grant_type: 'authorization_code',
          client_id: this.env.clientId,
          client_secret: this.env.clientSecret,
          code: p.code,
          state: p.state,
        }),
      },
    );
    const me = await this.call<{
      resultcode?: string;
      response?: { id?: string; nickname?: string; name?: string };
    }>('사용자 정보 조회', 'https://openapi.naver.com/v1/nid/me', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (me.resultcode !== '00' || !me.response?.id)
      throw new SocialProviderError('네이버 사용자 ID 없음');
    return {
      provider: this.provider,
      providerId: me.response.id,
      email: null,
      name: clip(me.response.name, 50),
      nickname: clip(me.response.nickname, 30),
    };
  }
}

/**
 * Google 로그인 (OpenID Connect + PKCE)
 * 사용자 정보는 토큰 응답의 ID Token 에서 꺼낸다 → 서명·iss·aud·exp·nonce 검증 후에만 사용
 * 요청 범위(scope)는 openid email profile 만
 */
class GoogleProvider extends BaseProvider {
  readonly key = 'google' as const;
  readonly provider = AuthProvider.GOOGLE;
  override readonly usesPkce = true;
  override readonly usesNonce = true;

  constructor(
    env: ProviderEnv,
    fetchImpl: typeof fetch,
    private readonly verifier: GoogleIdTokenVerifier,
  ) {
    super(env, fetchImpl);
  }

  authorizeUrl(p: AuthorizeParams) {
    const q = this.form({
      client_id: this.env.clientId,
      redirect_uri: this.env.callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state: p.state,
      nonce: p.nonce,
      code_challenge: p.codeChallenge,
      code_challenge_method: p.codeChallenge ? 'S256' : undefined,
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }

  async fetchProfile(p: ExchangeParams): Promise<SocialProfile> {
    const token = await this.call<{ id_token?: string }>(
      '토큰 교환',
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: this.form({
          grant_type: 'authorization_code',
          client_id: this.env.clientId,
          client_secret: this.env.clientSecret,
          redirect_uri: this.env.callbackUrl,
          code: p.code,
          code_verifier: p.codeVerifier,
        }),
      },
    );
    if (!token.id_token || !p.nonce)
      throw new SocialProviderError('ID Token 없음');
    let claims;
    try {
      claims = await this.verifier.verify(token.id_token, {
        audience: this.env.clientId,
        nonce: p.nonce,
      });
    } catch (e) {
      this.logger.warn(`google ID Token 검증 실패: ${(e as Error).message}`);
      throw new SocialProviderError('ID Token 검증 실패');
    }
    const verified =
      claims.email_verified === true || claims.email_verified === 'true';
    return {
      provider: this.provider,
      providerId: claims.sub,
      email: verified ? lowerEmail(claims.email) : null,
      name: clip(claims.name, 50),
      nickname: null,
    };
  }
}

/** 공급자 목록 — 환경변수에서 Client ID·Secret·Callback URL 을 읽는다 (비밀값은 프론트로 보내지 않는다) */
@Injectable()
export class SocialProviderRegistry {
  private readonly clients: Record<SocialProviderKey, SocialProviderClient>;

  constructor(config: ConfigService) {
    const env = (prefix: string): ProviderEnv => ({
      clientId: config.get<string>(`${prefix}_CLIENT_ID`, '').trim(),
      clientSecret: config.get<string>(`${prefix}_CLIENT_SECRET`, '').trim(),
      callbackUrl: config.get<string>(`${prefix}_CALLBACK_URL`, '').trim(),
    });
    const f: typeof fetch = (...args) => fetch(...args);
    this.clients = {
      kakao: new KakaoProvider(env('KAKAO'), f),
      naver: new NaverProvider(env('NAVER'), f),
      google: new GoogleProvider(
        env('GOOGLE'),
        f,
        new GoogleIdTokenVerifier(f),
      ),
    };
  }

  get(key: SocialProviderKey) {
    return this.clients[key];
  }

  /** 화면에서 버튼 활성화 여부를 정하는 데 쓰는 설정 현황 (비밀값 자체는 포함하지 않음) */
  status(): Record<SocialProviderKey, boolean> {
    return {
      kakao: this.clients.kakao.configured(),
      naver: this.clients.naver.configured(),
      google: this.clients.google.configured(),
    };
  }
}

export const testing = { KakaoProvider, NaverProvider, GoogleProvider };
