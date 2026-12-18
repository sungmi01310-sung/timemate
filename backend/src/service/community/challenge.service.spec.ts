import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ChallengeService, challengePhase, progressPercent } from './challenge.service.js';
import { CommunityEvents } from './community.events.js';
import type { ChallengeRepository } from '../../repository/community/challenge.repository.js';
import type { CommunityImageStorage } from './community-image.storage.js';
import { addDays, dateKeyToDbDate, todayKst } from '../../common/util/kst-time.util.js';

const today = todayKst();
const d = (n: number) => dateKeyToDbDate(addDays(today, n));
const ch = (over: Record<string, unknown> = {}) => ({
  id: 4,
  creatorId: 10,
  title: '쉐도잉',
  category: 'language',
  imageUrl: null,
  description: 'x',
  goal: 'g',
  certMethod: 'c',
  startDate: d(-3),
  endDate: d(10),
  targetCount: 3,
  isSample: false,
  creator: { id: 10, memberNickname: 'n', memberProfile: null },
  _count: { participants: 2 },
  ...over,
});

function setup(over: Record<string, unknown> = {}) {
  const repo = {
    findById: vi.fn().mockResolvedValue(ch(over)),
    findParticipant: vi.fn().mockResolvedValue({ id: 7, status: 'ACTIVE' }),
    hasCheckIn: vi.fn().mockResolvedValue(null),
    createCheckIn: vi.fn().mockResolvedValue({ id: 1, content: 'ok', imageUrl: null, createdAt: new Date(), participant: { member: { id: 20, memberNickname: 'B', memberProfile: null } } }),
    findMyCheckInDates: vi.fn().mockResolvedValue([{ checkInDate: d(-1) }, { checkInDate: d(0) }]),
    create: vi.fn().mockResolvedValue({ id: 4 }),
    takePendingImage: vi.fn(),
  };
  const storage = { toPublicUrl: (p: string | null) => p, remove: vi.fn() };
  const events = new CommunityEvents();
  const notified: unknown[] = [];
  events.on('challenge.updated', (e) => notified.push(e));
  return { service: new ChallengeService(repo as unknown as ChallengeRepository, storage as unknown as CommunityImageStorage, events), repo, notified };
}

describe('챌린지 규칙', () => {
  it('단계는 오늘(KST) 기준', () => {
    expect(challengePhase({ startDate: d(1), endDate: d(5) }, today)).toBe('UPCOMING');
    expect(challengePhase({ startDate: d(0), endDate: d(0) }, today)).toBe('ONGOING');
    expect(challengePhase({ startDate: d(-5), endDate: d(-1) }, today)).toBe('ENDED');
  });

  it('진행률: 내림, 최대 100', () => {
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(5, 3)).toBe(100);
    expect(progressPercent(0, 15)).toBe(0);
  });

  it('인증: 서버 오늘 날짜로 저장 + 진행률 서버 계산', async () => {
    const { service, repo } = setup();
    const r = await service.checkIn(4, 20, { content: 'ok' });
    expect(repo.createCheckIn.mock.calls[0][1]).toEqual(dateKeyToDbDate(today));
    expect(r.progress).toMatchObject({ checkInCount: 2, percent: 66, checkedInToday: true, canCheckIn: false });
    expect(r.checkIn.author.nickname).toBe('B');
  });

  it('기간 밖 인증 400 (시작 전·종료 후), 미참여 400', async () => {
    let s = setup({ startDate: d(1), endDate: d(5) });
    await expect(s.service.checkIn(4, 20, { content: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    s = setup({ startDate: d(-5), endDate: d(-1) });
    await expect(s.service.checkIn(4, 20, { content: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    s = setup();
    s.repo.findParticipant.mockResolvedValueOnce({ id: 7, status: 'WITHDRAWN' });
    await expect(s.service.checkIn(4, 20, { content: 'x' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('하루 2번째 인증 409 (조회 단계 · 동시 요청 UNIQUE 위반 모두)', async () => {
    const { service, repo, notified } = setup();
    repo.hasCheckIn.mockResolvedValueOnce({ id: 1 });
    await expect(service.checkIn(4, 20, { content: 'x' })).rejects.toBeInstanceOf(ConflictException);
    expect(notified).toHaveLength(0); // 실패한 인증은 알리지 않음
    repo.createCheckIn.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await expect(service.checkIn(4, 20, { content: 'x' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('만들기: 목표 횟수 > 기간 일수면 400, 과거 시작 400', async () => {
    const { service, repo } = setup();
    const base = { title: 't', category: 'dev', description: 'd', goal: 'g', certMethod: 'c' } as const;
    await expect(service.create(10, { ...base, startDate: addDays(today, 1), endDate: addDays(today, 3), targetCount: 4 } as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create(10, { ...base, startDate: addDays(today, -1), endDate: addDays(today, 3), targetCount: 1 } as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.create).not.toHaveBeenCalled();
  });
});
