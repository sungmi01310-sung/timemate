import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BookingService } from './booking.service.js';
import { kstDateTimeToUtc } from '../../common/util/kst-time.util.js';

const NOW = new Date('2026-12-18T00:00:00Z');
const talent = {
  id: 1, providerId: 10, status: 'ACTIVE', title: '영상 편집', durationMinutes: 120, meetingType: 'BOTH', location: '서울 마포구',
  availability: [{ dayOfWeek: 2, startMinute: 19 * 60, endMinute: 22 * 60 }],
  blockedDates: [{ date: new Date('2026-12-29T00:00:00Z') }],
};

function setup() {
  const tx = { talent: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE', provider: { memberStatus: 'ACTIVE' } }) } };
  const bookingRepo = {
    transaction: vi.fn((fn: (t: unknown) => unknown) => fn(tx)),
    lockMembers: vi.fn(),
    create: vi.fn().mockResolvedValue({ id: 7, histories: [{ id: 501 }] }),
    findParties: vi.fn(),
    changeStatus: vi.fn().mockResolvedValue(true),
    findDetail: vi.fn(),
  };
  const talentRepo = { findDetailById: vi.fn().mockResolvedValue(talent), findBusyIntervals: vi.fn().mockResolvedValue([]) };
  const outbox = { add: vi.fn(), kick: vi.fn() };
  const service = new BookingService(bookingRepo as never, talentRepo as never, { toPublicUrl: (v: unknown) => v } as never, outbox as never);
  vi.spyOn(service, 'toDetail').mockReturnValue({} as never);
  vi.spyOn(service, 'detail').mockResolvedValue({} as never);
  return { service, bookingRepo, talentRepo, outbox };
}

const dto = (startAt: string, extra = {}) => ({ talentId: 1, startAt, message: '안녕하세요 신청합니다', ...extra });

describe('BookingService.create', () => {
  it('정상 신청: 회원 잠금 후 PENDING + 서버 계산 코인 + 스냅샷으로 저장', async () => {
    const { service, bookingRepo, outbox } = setup();
    await service.create(20, dto('2026-12-22T19:00:00+09:00', { meetingType: 'OFFLINE' }), NOW);
    // 같은 트랜잭션에 Outbox 기록(버전 = 첫 이력 id), 커밋 후 kick
    expect(outbox.add).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ eventType: 'booking.requested', bookingId: 7, version: 501, memberIds: [20, 10] }));
    expect(outbox.kick).toHaveBeenCalledTimes(1);
    expect(bookingRepo.lockMembers).toHaveBeenCalledWith(expect.anything(), [10, 20]);
    const [, data, changedBy] = bookingRepo.create.mock.calls[0];
    expect(data).toMatchObject({
      requesterId: 20, providerId: 10, status: 'PENDING', requiredTimeCoin: 2, durationMinutes: 120,
      meetingType: 'OFFLINE', location: '서울 마포구', talentTitle: '영상 편집',
    });
    expect(data.startAt).toEqual(kstDateTimeToUtc('2026-12-22', 19 * 60));
    expect(data.endAt).toEqual(kstDateTimeToUtc('2026-12-22', 21 * 60));
    expect(changedBy).toBe(20);
  });

  it('본인 재능 신청은 400', async () => {
    const { service } = setup();
    await expect(service.create(10, dto('2026-12-22T19:00:00+09:00'), NOW)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['과거 시각', '2026-12-17T19:00:00+09:00'],
    ['가능 시간 밖', '2026-12-22T21:00:00+09:00'],
    ['가능 요일 아님', '2026-12-23T19:00:00+09:00'],
    ['예약 불가 날짜', '2026-12-29T19:00:00+09:00'],
    ['60일 초과', '2027-03-02T19:00:00+09:00'],
  ])('%s → 400', async (_, startAt) => {
    const { service, bookingRepo } = setup();
    await expect(service.create(20, dto(startAt), NOW)).rejects.toBeInstanceOf(BadRequestException);
    expect(bookingRepo.create).not.toHaveBeenCalled();
  });

  it('비활성 재능은 404', async () => {
    const { service, talentRepo } = setup();
    talentRepo.findDetailById.mockResolvedValueOnce({ ...talent, status: 'INACTIVE' });
    await expect(service.create(20, dto('2026-12-22T19:00:00+09:00'), NOW)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('잠금 후 겹치는 예약이 있으면 409, 저장하지 않음', async () => {
    const { service, bookingRepo, talentRepo } = setup();
    talentRepo.findBusyIntervals.mockResolvedValueOnce([{ id: 5, providerId: 10, requesterId: 30 }]);
    await expect(service.create(20, dto('2026-12-22T19:00:00+09:00'), NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(bookingRepo.create).not.toHaveBeenCalled();
  });
});

describe('BookingService 상태 변경', () => {
  const future = new Date(Date.now() + 86_400_000);
  const pending = { id: 7, requesterId: 20, providerId: 10, status: 'PENDING', startAt: future };

  it('제3자는 404 (존재 여부 비공개)', async () => {
    const { service, bookingRepo } = setup();
    bookingRepo.findParties.mockResolvedValue(pending);
    await expect(service.accept(7, 99)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('신청자가 수락·거절하면 403', async () => {
    const { service, bookingRepo } = setup();
    bookingRepo.findParties.mockResolvedValue(pending);
    await expect(service.accept(7, 20)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reject(7, 20)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('제공자 수락: PENDING → ACCEPTED 조건부 변경', async () => {
    const { service, bookingRepo } = setup();
    bookingRepo.findParties.mockResolvedValue(pending);
    await service.accept(7, 10);
    expect(bookingRepo.changeStatus).toHaveBeenCalledWith(7, 'PENDING', 'ACCEPTED', 10, null, {}, expect.any(Function));
  });

  it('거절 사유는 rejectReason 과 이력에 저장', async () => {
    const { service, bookingRepo } = setup();
    bookingRepo.findParties.mockResolvedValue(pending);
    await service.reject(7, 10, '  일정이 안 맞아요 ');
    expect(bookingRepo.changeStatus).toHaveBeenCalledWith(7, 'PENDING', 'REJECTED', 10, '일정이 안 맞아요', { rejectReason: '일정이 안 맞아요' }, expect.any(Function));
  });

  it('이미 처리된 신청 / 동시 처리로 0건 변경 → 409', async () => {
    const { service, bookingRepo } = setup();
    bookingRepo.findParties.mockResolvedValue({ ...pending, status: 'CANCELLED' });
    await expect(service.accept(7, 10)).rejects.toBeInstanceOf(ConflictException);
    bookingRepo.findParties.mockResolvedValue(pending);
    bookingRepo.changeStatus.mockResolvedValueOnce(false);
    await expect(service.reject(7, 10)).rejects.toBeInstanceOf(ConflictException);
  });

  it('시작 시간이 지난 신청은 수락 불가 (409)', async () => {
    const { service, bookingRepo } = setup();
    bookingRepo.findParties.mockResolvedValue({ ...pending, startAt: new Date(Date.now() - 1000) });
    await expect(service.accept(7, 10)).rejects.toBeInstanceOf(ConflictException);
  });

  it('actionsFor: 역할·상태·시간에 따른 버튼', () => {
    const none = { canConfirm: false, canComplete: false, canDispute: false };
    expect(BookingService.actionsFor(pending as never, 10)).toEqual({ ...none, canAccept: true, canReject: true, canCancel: false });
    expect(BookingService.actionsFor(pending as never, 20)).toEqual({ ...none, canAccept: false, canReject: false, canCancel: true });
    expect(BookingService.actionsFor({ ...pending, status: 'REJECTED' } as never, 20).canCancel).toBe(false);
  });

  it('actionsFor: STEP 8 확정·완료·신고 버튼', () => {
    const past = new Date(Date.now() - 1000);
    // ACCEPTED: 신청자만 확정, 제공자는 취소 불가
    expect(BookingService.actionsFor({ ...pending, status: 'ACCEPTED' } as never, 20)).toMatchObject({ canConfirm: true, canCancel: true });
    expect(BookingService.actionsFor({ ...pending, status: 'ACCEPTED' } as never, 10)).toMatchObject({ canConfirm: false, canCancel: false });
    // CONFIRMED 시작 전: 양쪽 취소 가능, 완료·신고 불가
    expect(BookingService.actionsFor({ ...pending, status: 'CONFIRMED' } as never, 10)).toMatchObject({ canCancel: true, canComplete: false, canDispute: false });
    // CONFIRMED 시작 후: 취소 불가, 완료·신고 가능 / 본인이 이미 확인했으면 둘 다 불가
    const started = { ...pending, status: 'CONFIRMED', startAt: past, requesterCompletedAt: past, providerCompletedAt: null };
    expect(BookingService.actionsFor(started as never, 10)).toMatchObject({ canCancel: false, canComplete: true, canDispute: true });
    expect(BookingService.actionsFor(started as never, 20)).toMatchObject({ canCancel: false, canComplete: false, canDispute: false });
    // 제3자는 아무것도 못 함
    expect(Object.values(BookingService.actionsFor(started as never, 99)).some(Boolean)).toBe(false);
  });
});
