import { ConflictException, HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import {
  SocialAuthService,
  SocialFlowError,
  safeNextPath,
} from './social-auth.service.js';
import { SocialProviderError, testing } from './social-providers.js';
import { sha256 } from '../../../common/util/token.util.js';

/** Redis 대신 쓰는 메모리 저장소 (GETDEL 의미 그대로) */
function fakeRedis() {
  const store = new Map<string, string>();
  const counts = new Map<string, number>();
  return {
    store,
    setJson: vi.fn(
      async (k: string, v: unknown, _ttl: number) =>
        void store.set(k, JSON.stringify(v)),
    ),
    getJson: vi.fn(async (k: string) =>
      store.has(k) ? JSON.parse(store.get(k)!) : null,
    ),
    takeJson: vi.fn(async (k: string) => {
      const v = store.get(k);
      store.delete(k);
      return v ? JSON.parse(v) : null;
    }),
    deleteKey: vi.fn(async (k: string) => void store.delete(k)),
    increment: vi.fn(async (k: string) => {
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return counts.get(k)!;
    }),
  };
}

const profile = {
  provider: 'KAKAO',
  providerId: 'kakao-1',
  email: 'mate@kakao.com',
  name: '김메이트',
  nickname: '메이트',
};

function setup(opts: { configured?: boolean } = {}) {
  const redis = fakeRedis();
  const client = {
    key: 'kakao',
    provider: 'KAKAO',
    usesPkce: false,
    usesNonce: false,
    configured: vi.fn(() => opts.configured ?? true),
    authorizeUrl: vi.fn(
      (p: { state: string }) =>
        `https://kauth.kakao.com/oauth/authorize?state=${p.state}`,
    ),
    fetchProfile: vi.fn(async () => ({ ...profile })),
  };
  const registry = {
    get: vi.fn(() => client),
    status: vi.fn(() => ({ kakao: true, naver: false, google: true })),
  };
  const repo = {
    findBySocial: vi.fn(async () => null as unknown),
    findStatusById: vi.fn(async () => ({ id: 1, memberStatus: 'ACTIVE' })),
    existsByEmail: vi.fn(async () => false),
    existsByNickname: vi.fn(async () => false),
    createSocialMember: vi.fn(async (input: Record<string, unknown>) => ({
      id: 77,
      memberRole: 'USER',
      categories: [],
      skills: [],
      ...input,
    })),
    listAuthAccounts: vi.fn(
      async () => [] as { memberProvider: string; linkedAt: Date }[],
    ),
  };
  const tx = {
    $queryRaw: vi.fn(),
    authAccount: { findMany: vi.fn(), delete: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    authAccount: { create: vi.fn() },
  };
  const wallet = { grantInitial: vi.fn(async () => true) };
  const auth = {
    login: vi.fn(async () => ({
      accessToken: 'a',
      refreshToken: 'r',
      accessTtl: 900,
      refreshTtl: 86400,
      remember: false,
    })),
  };
  const service = new SocialAuthService(
    registry as never,
    redis as never,
    prisma as never,
    repo as never,
    wallet as never,
    auth as never,
  );
  return { service, redis, client, repo, prisma, tx, wallet, auth };
}

/** start → 공급자 URL 의 state 와 브라우저 쿠키 값을 꺼낸다 */
async function begin(
  s: ReturnType<typeof setup>,
  over: Partial<Parameters<SocialAuthService['start']>[0]> = {},
) {
  const { url, binding } = await s.service.start({
    provider: 'kakao',
    mode: 'login',
    remember: false,
    ip: '1.1.1.1',
    ...over,
  });
  return { state: new URL(url).searchParams.get('state')!, binding };
}
const cb = (
  s: ReturnType<typeof setup>,
  query: Record<string, unknown>,
  binding: string | undefined,
) => s.service.callback({ provider: 'kakao', query, binding, ip: '1.1.1.1' });

describe('SocialAuthService — 로그인 시작', () => {
  it('설정이 없는 공급자는 not_configured (가짜 로그인 없음)', async () => {
    const s = setup({ configured: false });
    await expect(begin(s)).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('계정 연결(link)은 로그인한 회원만', async () => {
    const s = setup();
    await expect(begin(s, { mode: 'link' })).rejects.toBeInstanceOf(
      SocialFlowError,
    );
  });

  it('state 원문은 Redis 키에 쓰지 않고 해시로 저장, TTL 과 브라우저 확인값 포함', async () => {
    const s = setup();
    const { state, binding } = await begin(s);
    expect(s.redis.store.has(`oauth:state:${sha256(state)}`)).toBe(true);
    expect([...s.redis.store.keys()].some((k) => k.includes(state))).toBe(
      false,
    );
    expect(
      JSON.parse(s.redis.store.get(`oauth:state:${sha256(state)}`)!)
        .bindingHash,
    ).toBe(sha256(binding));
    expect(s.redis.setJson.mock.calls[0][2]).toBe(600);
  });

  it('시작 요청이 너무 많으면 429', async () => {
    const s = setup();
    for (let i = 0; i < 30; i++) await begin(s);
    await expect(begin(s)).rejects.toBeInstanceOf(HttpException);
  });
});

describe('SocialAuthService — 콜백 보안', () => {
  it('state 없음·모르는 state → state 오류', async () => {
    const s = setup();
    expect(await cb(s, { code: 'c' }, 'x')).toMatchObject({
      kind: 'error',
      code: 'state',
    });
    expect(await cb(s, { code: 'c', state: 'unknown' }, 'x')).toMatchObject({
      kind: 'error',
      code: 'state',
    });
  });

  it('같은 state 재사용 → 두 번째는 state 오류 (일회용)', async () => {
    const s = setup();
    const { state, binding } = await begin(s);
    s.repo.findBySocial.mockResolvedValueOnce({
      memberId: 1,
      member: {
        id: 1,
        memberEmail: null,
        memberRole: 'USER',
        memberStatus: 'ACTIVE',
      },
    });
    expect((await cb(s, { code: 'c', state }, binding)).kind).toBe('login');
    expect(await cb(s, { code: 'c', state }, binding)).toMatchObject({
      kind: 'error',
      code: 'state',
    });
  });

  it('다른 브라우저(확인 쿠키 없음·불일치) → state 오류, 공급자 호출 안 함', async () => {
    const s = setup();
    const a = await begin(s);
    expect(await cb(s, { code: 'c', state: a.state }, undefined)).toMatchObject(
      { code: 'state' },
    );
    const b = await begin(s);
    expect(
      await cb(s, { code: 'c', state: b.state }, 'attacker-cookie'),
    ).toMatchObject({ code: 'state' });
    expect(s.client.fetchProfile).not.toHaveBeenCalled();
  });

  it('다른 공급자의 콜백 주소로 들어온 state → state 오류', async () => {
    const s = setup();
    const { state, binding } = await begin(s);
    expect(
      await s.service.callback({
        provider: 'google',
        query: { code: 'c', state },
        binding,
        ip: 'i',
      }),
    ).toMatchObject({ code: 'state' });
  });

  it('사용자 취소(error=access_denied) → cancelled, state 도 소비됨', async () => {
    const s = setup();
    const { state, binding } = await begin(s);
    expect(
      await cb(s, { error: 'access_denied', state }, binding),
    ).toMatchObject({ code: 'cancelled' });
    expect(await cb(s, { code: 'c', state }, binding)).toMatchObject({
      code: 'state',
    });
  });

  it('만료·잘못된 인가 코드(공급자 거절) → provider 오류, 회원 생성 없음', async () => {
    const s = setup();
    s.client.fetchProfile.mockRejectedValueOnce(
      new SocialProviderError('토큰 교환 실패'),
    );
    const { state, binding } = await begin(s);
    expect(await cb(s, { code: 'expired', state }, binding)).toMatchObject({
      code: 'provider',
    });
    expect(s.repo.createSocialMember).not.toHaveBeenCalled();
  });
});

describe('SocialAuthService — 로그인·가입', () => {
  it('연결된 소셜 계정 → 그 회원으로 로그인 (공급자 표시), next 유지', async () => {
    const s = setup();
    s.repo.findBySocial.mockResolvedValue({
      memberId: 5,
      member: {
        id: 5,
        memberEmail: 'a@a.com',
        memberRole: 'USER',
        memberStatus: 'ACTIVE',
      },
    });
    const { state, binding } = await begin(s, {
      next: '/my/coin',
      remember: true,
    });
    const r = await cb(s, { code: 'c', state }, binding);
    expect(r).toMatchObject({ kind: 'login', next: '/my/coin' });
    expect(s.auth.login).toHaveBeenCalledWith(
      {
        id: 5,
        memberEmail: 'a@a.com',
        memberProvider: 'KAKAO',
        memberRole: 'USER',
      },
      true,
    );
  });

  it('탈퇴·정지 회원의 소셜 계정 → account_unavailable', async () => {
    const s = setup();
    s.repo.findBySocial.mockResolvedValue({
      memberId: 5,
      member: {
        id: 5,
        memberEmail: null,
        memberRole: 'USER',
        memberStatus: 'SUSPENDED',
      },
    });
    const { state, binding } = await begin(s);
    expect(await cb(s, { code: 'c', state }, binding)).toMatchObject({
      code: 'account_unavailable',
    });
    expect(s.auth.login).not.toHaveBeenCalled();
  });

  it('처음 보는 소셜 계정 → 회원을 바로 만들지 않고 가입 대기 티켓만 발급', async () => {
    const s = setup();
    const { state, binding } = await begin(s);
    const r = await cb(s, { code: 'c', state }, binding);
    expect(r.kind).toBe('signup');
    expect(s.repo.createSocialMember).not.toHaveBeenCalled();
    expect(s.auth.login).not.toHaveBeenCalled();
  });

  async function pendingTicket(s: ReturnType<typeof setup>) {
    const { state, binding } = await begin(s);
    const r = await cb(s, { code: 'c', state }, binding);
    return (r as { ticket: string }).ticket;
  }
  const dto = {
    memberNickname: '새메이트',
    agreeTerms: true,
    agreePrivacy: true,
    agreeMarketing: false,
  };

  it('가입 완료: 회원+소셜계정 생성과 초기 코인을 같은 트랜잭션에서, 티켓 삭제', async () => {
    const s = setup();
    const ticket = await pendingTicket(s);
    const { member } = await s.service.completeSignup(ticket, dto, 'ip');
    expect(s.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(s.repo.createSocialMember).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'KAKAO',
        providerId: 'kakao-1',
        memberEmail: 'mate@kakao.com',
        memberNickname: '새메이트',
      }),
      expect.anything(),
    );
    expect(s.wallet.grantInitial).toHaveBeenCalledWith(expect.anything(), 77);
    expect(member.id).toBe(77);
    await expect(s.service.completeSignup(ticket, dto, 'ip')).rejects.toThrow(
      '만료',
    );
  });

  it('같은 이메일의 기존 회원이 있으면 자동 병합하지 않고 이메일 없이 생성', async () => {
    const s = setup();
    s.repo.existsByEmail.mockResolvedValue(true);
    const ticket = await pendingTicket(s);
    expect((await s.service.pending(ticket)).emailConflict).toBe(true);
    await s.service.completeSignup(ticket, dto, 'ip');
    expect(s.repo.createSocialMember).toHaveBeenCalledWith(
      expect.objectContaining({ memberEmail: null }),
      expect.anything(),
    );
  });

  it('동시 가입으로 (provider, providerId) UNIQUE 위반 → 409', async () => {
    const s = setup();
    s.repo.createSocialMember.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'x',
        meta: {
          target: 'tbl_auth_account_memberProvider_memberProviderId_key',
        },
      }),
    );
    const ticket = await pendingTicket(s);
    await expect(s.service.completeSignup(ticket, dto, 'ip')).rejects.toThrow(
      '이미 가입된 소셜 계정',
    );
  });

  it('닉네임 중복 → 409, 회원 생성 안 함', async () => {
    const s = setup();
    s.repo.existsByNickname.mockResolvedValue(true);
    const ticket = await pendingTicket(s);
    await expect(
      s.service.completeSignup(ticket, dto, 'ip'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(s.repo.createSocialMember).not.toHaveBeenCalled();
  });

  it('추천 닉네임은 규칙에 맞게 다듬고 이메일은 가려서 보여 준다', async () => {
    const s = setup();
    s.client.fetchProfile.mockResolvedValueOnce({
      ...profile,
      nickname: '메이트 🙂!',
    });
    const ticket = await pendingTicket(s);
    const p = await s.service.pending(ticket);
    expect(p.suggestedNickname).toBe('메이트_');
    expect(p.maskedEmail).toBe('ma***@kakao.com');
  });
});

describe('SocialAuthService — 계정 연결·해제', () => {
  const me = {
    id: 1,
    memberEmail: 'a@a.com',
    memberRole: 'USER',
    jti: 'j',
    exp: 0,
    provider: 'LOCAL',
  } as never;

  it('이미 다른 회원에 연결된 소셜 계정은 연결 불가', async () => {
    const s = setup();
    s.repo.findBySocial.mockResolvedValue({ memberId: 99, member: {} });
    const { state, binding } = await begin(s, { mode: 'link', memberId: 1 });
    expect(await cb(s, { code: 'c', state }, binding)).toMatchObject({
      kind: 'error',
      code: 'linked_to_other',
      mode: 'link',
    });
    expect(s.prisma.authAccount.create).not.toHaveBeenCalled();
  });

  it('link 모드: state 에 저장된 회원에게 연결', async () => {
    const s = setup();
    const { state, binding } = await begin(s, { mode: 'link', memberId: 1 });
    expect(await cb(s, { code: 'c', state }, binding)).toMatchObject({
      kind: 'linked',
    });
    expect(s.prisma.authAccount.create).toHaveBeenCalledWith({
      data: {
        memberId: 1,
        memberProvider: 'KAKAO',
        memberProviderId: 'kakao-1',
      },
    });
  });

  it('마지막 로그인 수단은 해제 불가 (회원 행 잠금 후 확인)', async () => {
    const s = setup();
    s.tx.authAccount.findMany.mockResolvedValue([
      { id: 3, memberProvider: 'KAKAO' },
    ]);
    await expect(s.service.unlink(me, 'kakao')).rejects.toThrow(
      '마지막 로그인 수단',
    );
    expect(s.tx.$queryRaw).toHaveBeenCalled();
    expect(s.tx.authAccount.delete).not.toHaveBeenCalled();
  });

  it('다른 수단이 있으면 해제', async () => {
    const s = setup();
    s.tx.authAccount.findMany.mockResolvedValue([
      { id: 2, memberProvider: 'LOCAL' },
      { id: 3, memberProvider: 'KAKAO' },
    ]);
    await s.service.unlink(me, 'kakao');
    expect(s.tx.authAccount.delete).toHaveBeenCalledWith({ where: { id: 3 } });
  });
});

describe('safeNextPath (Open Redirect 방지)', () => {
  it.each([
    ['/my/coin', '/my/coin'],
    ['https://evil.example', '/'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['/login', '/'],
    [undefined, '/'],
  ])('%s → %s', (input, out) => expect(safeNextPath(input)).toBe(out));
});

describe('공급자 클라이언트', () => {
  const env = {
    clientId: 'id',
    clientSecret: 'secret',
    callbackUrl: 'http://localhost:4000/api/auth/x/callback',
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status });

  it('카카오: 인증되지 않은 이메일은 쓰지 않는다', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: 't' }))
      .mockResolvedValueOnce(
        json({
          id: 123,
          kakao_account: {
            email: 'a@b.com',
            is_email_valid: true,
            is_email_verified: false,
            profile: { nickname: '닉' },
          },
        }),
      );
    const p = await new testing.KakaoProvider(env, f as never).fetchProfile({
      code: 'c',
      state: 's',
    });
    expect(p).toMatchObject({ providerId: '123', email: null, nickname: '닉' });
  });

  it('카카오: 이메일 미동의(필드 없음)도 가입 가능', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: 't' }))
      .mockResolvedValueOnce(json({ id: 9, kakao_account: {} }));
    expect(
      await new testing.KakaoProvider(env, f as never).fetchProfile({
        code: 'c',
        state: 's',
      }),
    ).toMatchObject({ providerId: '9', email: null, nickname: null });
  });

  it('네이버: 토큰 응답의 error(200 이어도) → 공급자 오류', async () => {
    const f = vi.fn().mockResolvedValueOnce(
      json({
        error: 'invalid_request',
        error_description: 'no valid data in session',
      }),
    );
    await expect(
      new testing.NaverProvider(env, f as never).fetchProfile({
        code: 'c',
        state: 's',
      }),
    ).rejects.toBeInstanceOf(SocialProviderError);
  });

  it('네이버: 이메일은 인증 여부를 알 수 없어 저장하지 않는다', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: 't' }))
      .mockResolvedValueOnce(
        json({
          resultcode: '00',
          response: { id: 'nv1', email: 'x@naver.com', nickname: '네이' },
        }),
      );
    expect(
      await new testing.NaverProvider(env, f as never).fetchProfile({
        code: 'c',
        state: 's',
      }),
    ).toMatchObject({ providerId: 'nv1', email: null });
  });

  it('Google: 로그인 주소에 PKCE(S256)·nonce·최소 scope 포함, Secret 미포함', () => {
    const g = new testing.GoogleProvider(env, vi.fn() as never, {} as never);
    const verifier = 'v'.repeat(43);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const url = new URL(
      g.authorizeUrl({ state: 's', codeChallenge: challenge, nonce: 'n' }),
    );
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('nonce')).toBe('n');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.toString()).not.toContain('secret');
  });

  it('Google: ID Token 검증 실패 → 공급자 오류', async () => {
    const f = vi.fn().mockResolvedValueOnce(json({ id_token: 'x.y.z' }));
    const verifier = { verify: vi.fn().mockRejectedValue(new Error('bad')) };
    await expect(
      new testing.GoogleProvider(
        env,
        f as never,
        verifier as never,
      ).fetchProfile({ code: 'c', state: 's', nonce: 'n', codeVerifier: 'v' }),
    ).rejects.toBeInstanceOf(SocialProviderError);
  });

  it('설정 여부: 카카오는 Secret 선택, 네이버·구글은 필수', () => {
    expect(
      new testing.KakaoProvider(
        { ...env, clientSecret: '' },
        vi.fn() as never,
      ).configured(),
    ).toBe(true);
    expect(
      new testing.NaverProvider(
        { ...env, clientSecret: '' },
        vi.fn() as never,
      ).configured(),
    ).toBe(false);
    expect(
      new testing.KakaoProvider(
        { ...env, clientId: '' },
        vi.fn() as never,
      ).configured(),
    ).toBe(false);
  });
});
