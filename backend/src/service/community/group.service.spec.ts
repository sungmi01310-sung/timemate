import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { GroupService, displayStatus } from './group.service.js';
import { CommunityEvents } from './community.events.js';
import type { GroupRepository } from '../../repository/community/group.repository.js';
import type { CommunityImageStorage } from './community-image.storage.js';
import { addDays, dateKeyToDbDate, todayKst } from '../../common/util/kst-time.util.js';

const today = todayKst();
const d = (n: number) => dateKeyToDbDate(addDays(today, n));
const group = (over: Record<string, unknown> = {}) => ({
  id: 3,
  ownerId: 10,
  status: 'RECRUITING',
  joinPolicy: 'INSTANT',
  maxMembers: 3,
  recruitUntil: d(2),
  startDate: d(3),
  endDate: d(30),
  ...over,
});

function setup(over: Record<string, unknown> = {}) {
  const tx = {};
  const repo = {
    transaction: vi.fn((fn: (t: object) => unknown) => fn(tx)),
    lockGroup: vi.fn().mockResolvedValue(group(over)),
    findMembership: vi.fn().mockResolvedValue(null),
    countApproved: vi.fn().mockResolvedValue(1),
    upsertMembership: vi.fn(),
    setMemberStatus: vi.fn(),
    setGroupStatus: vi.fn(),
    rejectPending: vi.fn().mockResolvedValue({ count: 2 }),
    findActiveMemberIds: vi.fn().mockResolvedValue([10, 20, 30]),
  };
  const events = new CommunityEvents();
  const notified: { groupId: number; memberIds: number[] }[] = [];
  events.on('group.updated', (e) => notified.push(e));
  const service = new GroupService(repo as unknown as GroupRepository, {} as CommunityImageStorage, events);
  return { service, repo, notified };
}

describe('displayStatus (KST 날짜 기준)', () => {
  it('날짜에 따라 모집 중 → 마감 → 진행 중 → 종료', () => {
    expect(displayStatus(group() as never, today)).toBe('RECRUITING');
    expect(displayStatus(group({ recruitUntil: d(-1) }) as never, today)).toBe('CLOSED');
    expect(displayStatus(group({ status: 'CLOSED' }) as never, today)).toBe('CLOSED');
    expect(displayStatus(group({ startDate: d(0) }) as never, today)).toBe('IN_PROGRESS');
    expect(displayStatus(group({ startDate: d(-10), endDate: d(-1) }) as never, today)).toBe('COMPLETED');
    expect(displayStatus(group({ status: 'COMPLETED' }) as never, today)).toBe('COMPLETED');
  });
});

describe('GroupService 참여', () => {
  it('즉시 참여: 자리 있으면 APPROVED', async () => {
    const { service, repo } = setup();
    await expect(service.join(3, 20, {})).resolves.toMatchObject({ status: 'APPROVED' });
    expect(repo.lockGroup).toHaveBeenCalled(); // 행 잠금 후 인원 확인
    expect(repo.upsertMembership.mock.calls[0][2]).toBe(20);
  });

  it('정원이 차면 409, 저장하지 않음', async () => {
    const { service, repo } = setup();
    repo.countApproved.mockResolvedValueOnce(3);
    await expect(service.join(3, 20, {})).rejects.toBeInstanceOf(ConflictException);
    expect(repo.upsertMembership).not.toHaveBeenCalled();
  });

  it('group:updated 는 커밋 후 관련 회원에게만 (실패하면 없음)', async () => {
    const { service, repo, notified } = setup();
    repo.countApproved.mockResolvedValueOnce(3);
    await service.join(3, 20, {}).catch(() => undefined);
    expect(notified).toHaveLength(0);
    await service.join(3, 20, {});
    expect(notified).toEqual([{ groupId: 3, memberIds: [10, 20] }]);
    await service.close(3, 10);
    expect(notified[1]).toEqual({ groupId: 3, memberIds: [10, 20, 30] });
  });

  it('승인제는 PENDING, 중복·거절 이력·모임장·마감은 거부', async () => {
    const { service, repo } = setup({ joinPolicy: 'APPROVAL' });
    await expect(service.join(3, 20, {})).resolves.toMatchObject({ status: 'PENDING' });
    repo.findMembership.mockResolvedValueOnce({ status: 'PENDING' });
    await expect(service.join(3, 20, {})).rejects.toBeInstanceOf(ConflictException);
    repo.findMembership.mockResolvedValueOnce({ status: 'REJECTED' });
    await expect(service.join(3, 20, {})).rejects.toBeInstanceOf(ConflictException);
    await expect(service.join(3, 10, {})).rejects.toBeInstanceOf(BadRequestException);
    repo.lockGroup.mockResolvedValueOnce(group({ recruitUntil: d(-1) }));
    await expect(service.join(3, 20, {})).rejects.toBeInstanceOf(ConflictException);
  });

  it('수락: 모임장만, 잠금 후 정원 재확인', async () => {
    const { service, repo } = setup();
    repo.findMembership.mockResolvedValue({ id: 5, status: 'PENDING' });
    await expect(service.approve(3, 20, 21)).rejects.toBeInstanceOf(ForbiddenException);
    repo.countApproved.mockResolvedValueOnce(3);
    await expect(service.approve(3, 10, 21)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.approve(3, 10, 21)).resolves.toMatchObject({ status: 'APPROVED' });
    expect(repo.setMemberStatus).toHaveBeenCalledWith(5, 'APPROVED', {});
  });

  it('모집 마감: 대기 신청 거절, 이미 마감이면 400', async () => {
    const { service, repo } = setup();
    await expect(service.close(3, 10)).resolves.toMatchObject({ status: 'CLOSED', rejectedPending: 2 });
    repo.lockGroup.mockResolvedValueOnce(group({ status: 'CLOSED' }));
    await expect(service.close(3, 10)).rejects.toBeInstanceOf(BadRequestException);
  });
});
