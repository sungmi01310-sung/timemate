import { HttpException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';
import { JwtTokenService } from '../jwt/jwtToken.service.js';
import { parseDurationToSeconds, sha256 } from '../../common/util/token.util.js';
import { INVALID_CREDENTIALS_MESSAGE } from '../../config/auth.constants.js';

const config = (values: Record<string, string>) =>
  ({ get: (k: string, d?: unknown) => values[k] ?? d, getOrThrow: (k: string) => values[k] }) as unknown as ConfigService;

describe('token.util', () => {
  it('기간 문자열을 초로 변환한다', () => {
    expect(parseDurationToSeconds('15m')).toBe(900);
    expect(parseDurationToSeconds('7d')).toBe(604800);
    expect(parseDurationToSeconds('30')).toBe(30);
    expect(() => parseDurationToSeconds('1w')).toThrow();
  });
});

describe('AuthService.validateMember', () => {
  const redis = { getCount: vi.fn(), getTtl: vi.fn(), increment: vi.fn(), resetCount: vi.fn() };
  const repo = { findLocalAccountByEmail: vi.fn() };
  let service: AuthService;

  beforeEach(() => {
    vi.resetAllMocks();
    redis.getCount.mockResolvedValue(0);
    service = new AuthService({} as never, repo as never, {} as never, redis as never, config({}), { emitLogout: vi.fn() } as never, { securityAlert: vi.fn() } as never, { sendInBackground: vi.fn() } as never);
  });

  it('없는 계정과 틀린 비밀번호는 같은 메시지로 401', async () => {
    repo.findLocalAccountByEmail.mockResolvedValueOnce(null);
    const e1 = await service.validateMember('none@a.com', 'pw123456', 'ip').catch((e: unknown) => e);

    repo.findLocalAccountByEmail.mockResolvedValueOnce({
      id: 1, memberEmail: 'a@a.com', memberRole: 'USER', memberStatus: 'ACTIVE',
      socials: [{ memberPassword: await bcrypt.hash('right1234', 4) }],
    });
    const e2 = await service.validateMember('a@a.com', 'wrong1234', 'ip').catch((e: unknown) => e);

    expect(e1).toBeInstanceOf(UnauthorizedException);
    expect(e2).toBeInstanceOf(UnauthorizedException);
    expect((e1 as Error).message).toBe(INVALID_CREDENTIALS_MESSAGE);
    expect((e2 as Error).message).toBe(INVALID_CREDENTIALS_MESSAGE);
    expect(redis.increment).toHaveBeenCalledTimes(2);
  });

  it('실패 횟수 초과 시 DB 조회 없이 429', async () => {
    redis.getCount.mockResolvedValue(5);
    redis.getTtl.mockResolvedValue(600);
    const e = await service.validateMember('a@a.com', 'right1234', 'ip').catch((err: unknown) => err);
    expect((e as HttpException).getStatus()).toBe(429);
    expect(repo.findLocalAccountByEmail).not.toHaveBeenCalled();
  });

  it('정지된 계정은 비밀번호가 맞아도 401', async () => {
    repo.findLocalAccountByEmail.mockResolvedValue({
      id: 1, memberEmail: 'a@a.com', memberRole: 'USER', memberStatus: 'SUSPENDED',
      socials: [{ memberPassword: await bcrypt.hash('right1234', 4) }],
    });
    await expect(service.validateMember('a@a.com', 'right1234', 'ip')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('JwtTokenService.rotateRefreshToken', () => {
  const claims = { id: 1, email: 'a@a.com', provider: 'LOCAL', role: 'USER', sid: 's1', remember: true, jti: 'j' };
  const jwt = { verifyAsync: vi.fn(), signAsync: vi.fn() };
  const redis = { getRefreshSession: vi.fn(), deleteRefreshSession: vi.fn(), setRefreshSession: vi.fn() };
  let service: JwtTokenService;

  beforeEach(() => {
    vi.resetAllMocks();
    jwt.verifyAsync.mockResolvedValue(claims);
    jwt.signAsync.mockResolvedValue('new-token');
    service = new JwtTokenService(jwt as unknown as JwtService, redis as never, config({ JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b' }));
  });

  it('저장된 해시와 일치하면 같은 세션으로 새 토큰 발급', async () => {
    redis.getRefreshSession.mockResolvedValue(sha256('old-token'));
    const { issued } = await service.rotateRefreshToken('old-token');
    expect(issued.refreshToken).toBe('new-token');
    expect(issued.sessionId).toBe('s1');
    expect(redis.setRefreshSession).toHaveBeenCalledWith(1, 's1', sha256('new-token'), 604800);
  });

  it('이미 교체된 토큰을 다시 쓰면 세션을 폐기하고 401', async () => {
    redis.getRefreshSession.mockResolvedValue(sha256('newer-token'));
    await expect(service.rotateRefreshToken('old-token')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(redis.deleteRefreshSession).toHaveBeenCalledWith(1, 's1');
    expect(redis.setRefreshSession).not.toHaveBeenCalled();
  });

  it('Access / Refresh Secret 이 같으면 기동 실패', () => {
    expect(() => new JwtTokenService(jwt as never, redis as never, config({ JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' }))).toThrow();
  });
});
