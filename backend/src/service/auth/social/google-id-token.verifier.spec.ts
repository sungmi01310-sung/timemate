import { generateKeyPairSync, sign } from 'node:crypto';
import {
  GoogleIdTokenVerifier,
  IdTokenError,
} from './google-id-token.verifier.js';

/** 테스트용 RSA 키로 Google 형식의 ID Token 을 만든다 (실제 Google 키 아님) */
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const KID = 'test-kid';
const jwks = {
  keys: [
    {
      ...publicKey.export({ format: 'jwk' }),
      kid: KID,
      alg: 'RS256',
      use: 'sig',
    },
  ],
};
const NOW = 1_800_000_000_000;
const AUD = 'client-123.apps.googleusercontent.com';

const b64 = (o: unknown) =>
  Buffer.from(JSON.stringify(o)).toString('base64url');
function token(
  claims: Record<string, unknown>,
  header: Record<string, unknown> = { alg: 'RS256', kid: KID },
  key = privateKey,
) {
  const body = `${b64(header)}.${b64(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}
const good = (over: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  aud: AUD,
  azp: AUD,
  sub: 'google-user-1',
  iat: NOW / 1000 - 10,
  exp: NOW / 1000 + 3600,
  nonce: 'nonce-1',
  email: 'mate@gmail.com',
  email_verified: true,
  ...over,
});

describe('GoogleIdTokenVerifier', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let verifier: GoogleIdTokenVerifier;
  beforeEach(() => {
    fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(jwks), {
          headers: { 'cache-control': 'public, max-age=3600' },
        }),
      );
    verifier = new GoogleIdTokenVerifier(
      fetchMock as unknown as typeof fetch,
      () => NOW,
    );
  });
  const expectFail = (p: Promise<unknown>) =>
    expect(p).rejects.toBeInstanceOf(IdTokenError);

  it('서명·iss·aud·exp·nonce 가 맞으면 클레임 반환, 공개키는 캐시', async () => {
    const c = await verifier.verify(token(good()), {
      audience: AUD,
      nonce: 'nonce-1',
    });
    expect(c.sub).toBe('google-user-1');
    await verifier.verify(token(good()), { audience: AUD, nonce: 'nonce-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('nonce 불일치·누락 거부', async () => {
    await expectFail(
      verifier.verify(token(good()), { audience: AUD, nonce: 'other' }),
    );
    await expectFail(
      verifier.verify(token(good({ nonce: undefined })), {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
  });

  it('aud(다른 앱)·azp·iss(다른 발급자) 거부', async () => {
    await expectFail(
      verifier.verify(token(good({ aud: 'other-app' })), {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
    await expectFail(
      verifier.verify(token(good({ azp: 'other-app' })), {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
    await expectFail(
      verifier.verify(token(good({ iss: 'https://evil.example' })), {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
  });

  it('만료된 토큰 거부 (허용 오차 60초 초과)', async () => {
    await expectFail(
      verifier.verify(token(good({ exp: NOW / 1000 - 120 })), {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
  });

  it('서명 위조·다른 키로 서명·alg 바꿔치기 거부', async () => {
    const t = token(good());
    const [h, , s] = t.split('.');
    await expectFail(
      verifier.verify(`${h}.${b64(good({ sub: 'attacker' }))}.${s}`, {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
    const other = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    }).privateKey;
    await expectFail(
      verifier.verify(token(good(), undefined, other), {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
    await expectFail(
      verifier.verify(`${b64({ alg: 'none', kid: KID })}.${b64(good())}.`, {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
  });

  it('모르는 kid 거부, 형식 오류 거부', async () => {
    await expectFail(
      verifier.verify(token(good(), { alg: 'RS256', kid: 'unknown' }), {
        audience: AUD,
        nonce: 'nonce-1',
      }),
    );
    await expectFail(
      verifier.verify('not-a-jwt', { audience: AUD, nonce: 'nonce-1' }),
    );
  });
});
