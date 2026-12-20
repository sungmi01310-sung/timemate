import { Prisma } from '@prisma/client';
import { NotificationService, type NotifyInput } from './notification.service.js';
import { readNotificationPrefs } from '../../config/notification.constants.js';

const NOW = new Date('2026-12-20T12:00:00Z');
const input: NotifyInput = { recipientId: 10, actorId: 20, category: 'BOOKING', type: 'BOOKING_REQUESTED', title: '새 신청', content: '내용', eventKey: 'history:1' };

function setup(opts: { status?: string; prefs?: unknown; createError?: unknown } = {}) {
  const prisma = {
    member: { findUnique: vi.fn().mockResolvedValue({ memberStatus: opts.status ?? 'ACTIVE', preference: opts.prefs === undefined ? null : { notificationPreferences: opts.prefs } }) },
    notification: {
      create: opts.createError
        ? vi.fn().mockRejectedValue(opts.createError)
        : vi.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({ id: 1, ...data, readAt: null, createdAt: NOW, deletedAt: null, actor: null }),
          ),
      count: vi.fn().mockResolvedValue(3),
    },
  };
  const events = { emit: vi.fn() };
  return { service: new NotificationService(prisma as never, events as never), prisma, events };
}

describe('readNotificationPrefs', () => {
  it('저장된 값이 없으면 모두 켜짐', () => {
    expect(readNotificationPrefs(null)).toEqual({ booking: true, coin: true, chat: true, community: true, challenge: true, reminder: true });
  });
  it('STEP 10 의 trade=false 는 booking·coin 기본값으로 이어받는다', () => {
    expect(readNotificationPrefs({ trade: false, chat: true })).toMatchObject({ booking: false, coin: false, chat: true });
  });
  it('새 키가 있으면 trade 보다 우선', () => {
    expect(readNotificationPrefs({ trade: false, booking: true })).toMatchObject({ booking: true, coin: false });
  });
});

describe('NotificationService.notify', () => {
  it('저장 후 created 이벤트 (읽지 않은 수 포함)', async () => {
    const { service, events } = setup();
    const n = await service.notify(input);
    expect(n?.title).toBe('새 신청');
    expect(events.emit).toHaveBeenCalledWith('created', expect.objectContaining({ memberId: 10, unreadCount: 3 }));
  });

  it('본인 행동은 알리지 않는다', async () => {
    const { service, prisma } = setup();
    expect(await service.notify({ ...input, actorId: 10 })).toBeNull();
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it('allowSelf (챌린지 목표 달성) 는 본인에게도 보낸다', async () => {
    const { service } = setup();
    expect(await service.notify({ ...input, actorId: 10 }, { allowSelf: true })).not.toBeNull();
  });

  it('수신 설정이 꺼진 분류는 만들지 않는다', async () => {
    const { service, prisma } = setup({ prefs: { booking: false } });
    expect(await service.notify(input)).toBeNull();
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it('계정 보안(SYSTEM)은 설정과 무관하게 만든다', async () => {
    const { service } = setup({ prefs: { booking: false, coin: false, chat: false, community: false, challenge: false, reminder: false } });
    expect(await service.notify({ ...input, actorId: null, category: 'SYSTEM', type: 'PASSWORD_CHANGED' })).not.toBeNull();
  });

  it('리마인더는 분류(BOOKING)가 아니라 reminder 설정을 따른다', async () => {
    const { service } = setup({ prefs: { booking: true, reminder: false } });
    expect(await service.notify({ ...input, actorId: null, prefKey: 'reminder' })).toBeNull();
  });

  it('탈퇴 회원에게는 만들지 않는다', async () => {
    const { service } = setup({ status: 'WITHDRAWN' });
    expect(await service.notify(input)).toBeNull();
  });

  it('같은 사건(UNIQUE 충돌)은 조용히 건너뛰고 이벤트도 보내지 않는다', async () => {
    const dup = new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
    const { service, events } = setup({ createError: dup });
    expect(await service.notify(input)).toBeNull();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('저장 오류도 호출한 쪽(거래·채팅)으로 던지지 않는다', async () => {
    const { service } = setup({ createError: new Error('db down') });
    await expect(service.notify(input)).resolves.toBeNull();
  });
});
