import {
  createPublicKey,
  verify as verifySignature,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';
import { PROVIDER_TIMEOUT_MS } from '../../../config/social.constants.js';

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set([
  'accounts.google.com',
  'https://accounts.google.com',
]);
/** 서버 간 시계 차이 허용 범위 */
const CLOCK_SKEW_SECONDS = 60;
/** 모르는 kid 로 공개키 목록을 다시 받는 간격 제한 (위조 토큰으로 Google 에 요청을 쏟아내지 않게) */
const MIN_REFETCH_MS = 60_000;

export interface GoogleIdTokenClaims {
  iss: string;
  aud: string | string[];
  azp?: string;
  sub: string;
  exp: number;
  iat: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
}

export class IdTokenError extends Error {}

const decodePart = <T>(part: string): T =>
  JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as T;

/**
 * Google ID Token(OpenID Connect) 검증 — 추가 라이브러리 없이 Node 내장 crypto 사용
 *
 * 1) 헤더: alg 는 RS256 만 허용 (alg=none·HS256 바꿔치기 공격 차단), kid 로 공개키 선택
 * 2) 서명: Google 공개키 목록(JWKS)으로 RSA-SHA256 서명 확인. 공개키는 Cache-Control max-age 동안 메모리에 캐시
 * 3) 클레임: iss(발급자) · aud(우리 Client ID) · azp · exp(만료) · iat · nonce(로그인 요청 때 만든 값) 확인
 */
export class GoogleIdTokenVerifier {
  private keys = new Map<string, KeyObject>();
  private keysExpireAt = 0;
  private lastFetchAt = 0;

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async verify(
    idToken: string,
    expected: { audience: string; nonce: string },
  ): Promise<GoogleIdTokenClaims> {
    const parts = idToken.split('.');
    if (parts.length !== 3) throw new IdTokenError('ID Token 형식이 아닙니다.');

    let header: { alg?: string; kid?: string };
    let claims: GoogleIdTokenClaims;
    try {
      header = decodePart(parts[0]);
      claims = decodePart(parts[1]);
    } catch {
      throw new IdTokenError('ID Token 을 해석할 수 없습니다.');
    }
    if (header.alg !== 'RS256' || !header.kid)
      throw new IdTokenError('허용되지 않은 서명 방식입니다.');

    const key = await this.publicKey(header.kid);
    const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
    if (
      !verifySignature(
        'RSA-SHA256',
        signed,
        key,
        Buffer.from(parts[2], 'base64url'),
      )
    )
      throw new IdTokenError('서명이 올바르지 않습니다.');

    const nowSec = Math.floor(this.now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!GOOGLE_ISSUERS.has(claims.iss))
      throw new IdTokenError('발급자(iss)가 Google 이 아닙니다.');
    if (!audiences.includes(expected.audience))
      throw new IdTokenError('대상(aud)이 이 서비스가 아닙니다.');
    if (claims.azp && claims.azp !== expected.audience)
      throw new IdTokenError('azp 가 이 서비스가 아닙니다.');
    if (
      typeof claims.exp !== 'number' ||
      claims.exp + CLOCK_SKEW_SECONDS < nowSec
    )
      throw new IdTokenError('ID Token 이 만료되었습니다.');
    if (
      typeof claims.iat === 'number' &&
      claims.iat - CLOCK_SKEW_SECONDS > nowSec
    )
      throw new IdTokenError('발급 시각이 미래입니다.');
    if (!claims.nonce || claims.nonce !== expected.nonce)
      throw new IdTokenError('nonce 가 일치하지 않습니다.');
    if (!claims.sub) throw new IdTokenError('사용자 식별자(sub)가 없습니다.');
    return claims;
  }

  private async publicKey(kid: string): Promise<KeyObject> {
    const fresh = this.now() < this.keysExpireAt;
    if (fresh && this.keys.has(kid)) return this.keys.get(kid)!;
    // 캐시가 만료됐거나, Google 이 키를 교체해 모르는 kid 가 왔을 때만 다시 받는다
    if (!fresh || this.now() - this.lastFetchAt > MIN_REFETCH_MS)
      await this.fetchKeys();
    const key = this.keys.get(kid);
    if (!key) throw new IdTokenError('알 수 없는 서명 키(kid)입니다.');
    return key;
  }

  private async fetchKeys() {
    this.lastFetchAt = this.now();
    const res = await this.fetchImpl(GOOGLE_JWKS_URL, {
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!res.ok)
      throw new IdTokenError(
        `Google 공개키를 가져오지 못했습니다. (${res.status})`,
      );
    const body = (await res.json()) as {
      keys?: (JsonWebKey & { kid?: string })[];
    };
    const next = new Map<string, KeyObject>();
    for (const jwk of body.keys ?? []) {
      if (jwk.kid && jwk.kty === 'RSA')
        next.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    }
    const maxAge = Number(
      /max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600,
    );
    this.keys = next;
    this.keysExpireAt = this.now() + Math.min(maxAge, 86400) * 1000;
  }
}
