import { UnauthorizedException } from '@nestjs/common';
import {
  SocketAuthError,
  SocketAuthService,
  readCookie,
} from './socket-auth.service.js';
import { systemText } from '../../repository/chat/chat-system.writer.js';

describe('readCookie', () => {
  it('이름이 정확히 같은 쿠키만 읽는다', () => {
    expect(
      readCookie('a=1; accessToken=abc.def; xaccessToken=zzz', 'accessToken'),
    ).toBe('abc.def');
    expect(readCookie('xaccessToken=zzz', 'accessToken')).toBeNull();
    expect(readCookie(undefined, 'accessToken')).toBeNull();
    expect(readCookie('accessToken=a%20b', 'accessToken')).toBe('a b');
  });
});

describe('SocketAuthService', () => {
  const claims = { id: 7, jti: 'j1', exp: Math.floor(Date.now() / 1000) + 600 };
  function setup() {
    const jwt = { verifyAccessToken: vi.fn().mockResolvedValue(claims) };
    const redis = {
      isBlacklisted: vi.fn().mockResolvedValue(false),
      getTokensRevokedBefore: vi.fn().mockResolvedValue(null),
    };
    const members = {
      findStatusById: vi
        .fn()
        .mockResolvedValue({ id: 7, memberStatus: 'ACTIVE' }),
    };
    return {
      jwt,
      redis,
      members,
      service: new SocketAuthService(
        jwt as never,
        redis as never,
        members as never,
      ),
    };
  }

  it('쿠키의 토큰으로 회원을 확인한다 (클라이언트가 보낸 id 는 쓰지 않음)', async () => {
    const { service } = setup();
    await expect(service.authenticate('accessToken=t')).resolves.toEqual({
      memberId: 7,
      jti: 'j1',
      exp: claims.exp,
    });
  });

  it('쿠키 없음 → UNAUTHENTICATED', async () => {
    const { service } = setup();
    await expect(service.authenticate('other=1')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('만료·위조 → AUTH_EXPIRED', async () => {
    const { jwt, service } = setup();
    jwt.verifyAccessToken.mockRejectedValue(new UnauthorizedException());
    await expect(service.authenticate('accessToken=t')).rejects.toMatchObject({
      code: 'AUTH_EXPIRED',
    });
  });

  it('로그아웃된 토큰 → UNAUTHENTICATED', async () => {
    const { redis, service } = setup();
    redis.isBlacklisted.mockResolvedValue(true);
    await expect(service.authenticate('accessToken=t')).rejects.toBeInstanceOf(
      SocketAuthError,
    );
  });

  it('정지된 회원 → UNAUTHENTICATED', async () => {
    const { members, service } = setup();
    members.findStatusById.mockResolvedValue({
      id: 7,
      memberStatus: 'SUSPENDED',
    });
    await expect(service.authenticate('accessToken=t')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });
});

describe('systemText', () => {
  it('상태 변경 문구 + 사유', () => {
    expect(systemText(null, 'PENDING', null)).toBe('예약 신청이 도착했어요.');
    expect(systemText('PENDING', 'REJECTED', '일정이 안 맞아요')).toBe(
      '제공자가 신청을 거절했어요. (일정이 안 맞아요)',
    );
  });
  it('같은 상태 이력(완료 확인 한쪽)', () => {
    expect(systemText('CONFIRMED', 'CONFIRMED', '신청자 완료 확인')).toBe(
      '신청자 완료 확인했어요.',
    );
  });
});
