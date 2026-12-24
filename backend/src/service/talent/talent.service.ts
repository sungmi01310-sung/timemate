import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MeetingType, ProfileVisibility, TalentStatus, type Prisma } from '@prisma/client';
import {
  TalentRepository,
  type AvailabilityRow,
  type TalentWithDetail,
  type TalentWithSummary,
} from '../../repository/talent/talent.repository.js';
import { MediaStorage } from '../upload/media-storage.service.js';
import type { AvailabilityQuery, CreateTalentDTO, TalentSearchQuery, UpdateTalentDTO } from '../../domain/dto/talent.dto.js';
import type {
  TalentAvailabilityResponse,
  TalentDetailResponse,
  TalentPageResponse,
  TalentSummaryResponse,
} from '../../domain/response/talent.response.js';
import { AVAILABILITY_MAX_RANGE_DAYS, BOOKING_WINDOW_DAYS, coinOf } from '../../config/booking.constants.js';
import {
  SERVICE_TIMEZONE,
  addDays,
  dateKeyToDbDate,
  dbDateToKey,
  diffDays,
  hhmmToMinute,
  isValidDateKey,
  kstDateTimeToUtc,
  minuteToHHmm,
  toKstIso,
  todayKst,
} from '../../common/util/kst-time.util.js';
import type { UploadedImageFile } from '../../type/upload.type.js';
import { FILE_REF } from '../../config/upload.constants.js';
import { buildDaySlots, validateWeeklyRules } from '../../common/util/slot.util.js';

const DEFAULT_RANGE_DAYS = 41; // 기본 6주 (달력 두 달 정도)

const asStringArray = (v: Prisma.JsonValue): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * 재능 서비스 — 등록·수정·비활성화·검색·상세·일정(슬롯)
 * 회원 ID 는 항상 컨트롤러가 JWT 에서 꺼낸 값만 받는다.
 */
@Injectable()
export class TalentService {
  constructor(
    private readonly talentRepository: TalentRepository,
    private readonly imageStorage: MediaStorage,
  ) {}

  // ───────────────────────── 변환 ─────────────────────────

  /**
   * 제공자 소개 노출 — 회원 설정의 공개 범위(STEP 10)를 따른다. 본인은 항상 본다.
   * PUBLIC 누구나 / MEMBERS 로그인 회원만 / PRIVATE 본인만 (viewerId 가 없으면 비회원으로 본다)
   */
  private visibleIntroduction(t: TalentWithSummary, viewerId?: number) {
    const v = t.provider.preference?.profileVisibility ?? ProfileVisibility.PUBLIC;
    if (viewerId === t.provider.id || v === ProfileVisibility.PUBLIC) return t.provider.memberIntroduction;
    if (v === ProfileVisibility.MEMBERS && viewerId !== undefined) return t.provider.memberIntroduction;
    return null;
  }

  toSummary(t: TalentWithSummary, viewerId?: number): TalentSummaryResponse {
    return {
      id: t.id,
      title: t.title,
      category: t.category,
      summary: t.summary,
      imageUrl: this.imageStorage.toPublicUrl(t.imageUrl),
      durationMinutes: t.durationMinutes,
      requiredTimeCoin: coinOf(t.durationMinutes),
      meetingType: t.meetingType,
      location: t.location,
      status: t.status,
      bookingCount: t._count.bookings,
      provider: {
        id: t.provider.id,
        nickname: t.provider.memberNickname,
        profileImageUrl: t.provider.memberProfile,
        introduction: this.visibleIntroduction(t, viewerId),
      },
      createdAt: toKstIso(t.createdAt),
      updatedAt: toKstIso(t.updatedAt),
    };
  }

  toDetail(t: TalentWithDetail, viewerId?: number): TalentDetailResponse {
    return Object.assign(this.toSummary(t, viewerId), {
      description: t.description,
      offerings: asStringArray(t.offerings),
      targets: asStringArray(t.targets),
      materials: asStringArray(t.materials),
      process: asStringArray(t.process),
      notes: asStringArray(t.notes),
      availability: t.availability.map((a) => ({ dayOfWeek: a.dayOfWeek, start: minuteToHHmm(a.startMinute), end: minuteToHHmm(a.endMinute) })),
      blockedDates: t.blockedDates.map((b) => dbDateToKey(b.date)),
      isOwner: viewerId === t.providerId,
    });
  }

  // ───────────────────────── 검증 ─────────────────────────

  private toAvailabilityRows(dto: { availability: { dayOfWeek: number; start: string; end: string }[] }, duration: number): AvailabilityRow[] {
    const rows = dto.availability.map((a) => ({ dayOfWeek: a.dayOfWeek, startMinute: hhmmToMinute(a.start), endMinute: hhmmToMinute(a.end) }));
    const error = validateWeeklyRules(rows, duration);
    if (error) throw new BadRequestException(error);
    return rows;
  }

  private toBlockedDates(dates: string[]) {
    for (const d of dates) {
      if (!isValidDateKey(d)) throw new BadRequestException(`존재하지 않는 날짜예요: ${d}`);
    }
    return [...new Set(dates)].map(dateKeyToDbDate);
  }

  /** 오프라인 진행이 가능하면 지역 필수, 온라인 전용이면 지역 저장 안 함 */
  private normalizeLocation(meetingType: MeetingType, location: string | null | undefined) {
    if (meetingType === MeetingType.ONLINE) return null;
    if (!location) throw new BadRequestException('오프라인 진행 시 지역을 입력해 주세요.');
    return location;
  }

  /** 소유자 확인 — 없으면 404, 다른 사람 것이면 403 */
  private async getOwned(id: number, memberId: number) {
    const talent = await this.talentRepository.findOwnerAndStatus(id);
    if (!talent) throw new NotFoundException('재능을 찾을 수 없어요.');
    if (talent.providerId !== memberId) throw new ForbiddenException('본인이 등록한 재능만 수정할 수 있어요.');
    return talent;
  }

  // ───────────────────────── 등록·수정 ─────────────────────────

  async create(memberId: number, dto: CreateTalentDTO) {
    const availability = this.toAvailabilityRows(dto, dto.durationMinutes);
    const blockedDates = this.toBlockedDates(dto.blockedDates ?? []);
    const talent = await this.talentRepository.create(
      memberId,
      {
        title: dto.title,
        category: dto.category,
        summary: dto.summary,
        description: dto.description,
        durationMinutes: dto.durationMinutes,
        meetingType: dto.meetingType,
        location: this.normalizeLocation(dto.meetingType, dto.location),
        offerings: dto.offerings,
        targets: dto.targets ?? [],
        materials: dto.materials ?? [],
        process: dto.process ?? [],
        notes: dto.notes ?? [],
      },
      availability,
      blockedDates,
    );
    return this.toDetail(talent, memberId);
  }

  async update(id: number, memberId: number, dto: UpdateTalentDTO) {
    const current = await this.getOwned(id, memberId);
    if (current.status !== TalentStatus.ACTIVE) throw new BadRequestException('비활성화된 재능은 수정할 수 없어요.');

    const duration = dto.durationMinutes ?? current.durationMinutes;
    const meetingType = dto.meetingType ?? current.meetingType;
    const location = this.normalizeLocation(meetingType, dto.location !== undefined ? dto.location : current.location);

    // 진행 시간만 바꿔도 기존 가능 시간대가 충분한지 다시 확인해야 한다
    let availability: AvailabilityRow[] | undefined;
    if (dto.availability) {
      availability = this.toAvailabilityRows({ availability: dto.availability }, duration);
    } else if (dto.durationMinutes !== undefined) {
      const detail = await this.talentRepository.findDetailById(id);
      const error = validateWeeklyRules(detail?.availability ?? [], duration);
      if (error) throw new BadRequestException(`${error} 예약 가능 시간도 함께 수정해 주세요.`);
    }

    const data: Prisma.TalentUncheckedUpdateInput = {
      title: dto.title,
      category: dto.category,
      summary: dto.summary,
      description: dto.description,
      durationMinutes: dto.durationMinutes,
      meetingType: dto.meetingType,
      location,
      offerings: dto.offerings,
      targets: dto.targets,
      materials: dto.materials,
      process: dto.process,
      notes: dto.notes,
    };
    const talent = await this.talentRepository.update(
      id,
      data,
      availability,
      dto.blockedDates ? this.toBlockedDates(dto.blockedDates) : undefined,
    );
    return this.toDetail(talent, memberId);
  }

  /** 삭제 대신 비활성화 — 예약 이력을 보존하고 새 신청만 막는다 */
  async deactivate(id: number, memberId: number) {
    const talent = await this.getOwned(id, memberId);
    if (talent.status === TalentStatus.INACTIVE) return;
    await this.talentRepository.deactivate(id);
  }

  /**
   * 공개·비공개 전환 (STEP 10) — 비공개로 바꿔도 기존 신청·거래·정산은 그대로 진행된다 (새 신청만 막힘).
   * 본인 재능만 바꿀 수 있다.
   */
  async setStatus(id: number, memberId: number, status: TalentStatus) {
    await this.getOwned(id, memberId);
    return this.toDetail(await this.talentRepository.setStatus(id, status), memberId);
  }

  /**
   * 이미지 교체: 새 파일 연결(또는 저장) → DB 반영 → 이전 파일 삭제 (DB 실패 시 새 파일 정리)
   * STEP 16 — fileId 가 있으면 직접 업로드로 검증된 파일을 연결, 없으면 기존 multipart 파일을 같은 규칙으로 검증해 저장
   */
  async replaceImage(id: number, memberId: number, file: UploadedImageFile | undefined, fileId?: string) {
    const talent = await this.getOwned(id, memberId);
    if (talent.status !== TalentStatus.ACTIVE) throw new BadRequestException('비활성화된 재능은 수정할 수 없어요.');
    const storedPath = fileId
      ? await this.imageStorage.claim(memberId, fileId, ['TALENT'], FILE_REF.TALENT, id)
      : await this.imageStorage.saveDirect(memberId, 'TALENT', file, FILE_REF.TALENT, id);
    let updated: TalentWithDetail;
    try {
      updated = await this.talentRepository.updateImage(id, storedPath);
    } catch (e) {
      await this.imageStorage.unclaim(storedPath);
      throw e;
    }
    await this.imageStorage.remove(talent.imageUrl);
    return this.toDetail(updated, memberId);
  }

  async removeImage(id: number, memberId: number) {
    const talent = await this.getOwned(id, memberId);
    const updated = await this.talentRepository.updateImage(id, null);
    await this.imageStorage.remove(talent.imageUrl);
    return this.toDetail(updated, memberId);
  }

  // ───────────────────────── 조회 ─────────────────────────

  async search(query: TalentSearchQuery): Promise<TalentPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 9;
    const and: Prisma.TalentWhereInput[] = [];

    if (query.q) {
      and.push({ OR: [{ title: { contains: query.q } }, { summary: { contains: query.q } }, { description: { contains: query.q } }] });
    }
    if (query.category) and.push({ category: query.category });
    if (query.mode === 'online') and.push({ meetingType: { in: [MeetingType.ONLINE, MeetingType.BOTH] } });
    if (query.mode === 'offline') and.push({ meetingType: { in: [MeetingType.OFFLINE, MeetingType.BOTH] } });
    if (query.region) and.push({ location: { contains: query.region } });
    if (query.provider) and.push({ providerId: query.provider });
    if (query.ids) and.push({ id: { in: query.ids.split(',').map(Number) } });
    // "내 코인 이내" — 필요 코인(=진행 시간) ≤ maxCoin. 검색 조건일 뿐 잔액 검증은 거래 확정 때 서버가 다시 한다.
    if (query.maxCoin !== undefined) and.push({ durationMinutes: { lte: query.maxCoin * 60 } });
    if (query.hours) {
      const hours = [...new Set(query.hours.split(',').map(Number))];
      and.push({
        OR: hours.map((h) => (h >= 3 ? { durationMinutes: { gte: 180 } } : { durationMinutes: h * 60 })),
      });
    }

    // 평점 데이터는 아직 없으므로 rating 은 최신순으로 대체 (화면에도 안내)
    const orderBy: Prisma.TalentOrderByWithRelationInput[] =
      query.sort === 'latest' || query.sort === 'rating'
        ? [{ createdAt: 'desc' }, { id: 'desc' }]
        : [{ bookings: { _count: 'desc' } }, { createdAt: 'desc' }, { id: 'desc' }];

    const { items, total } = await this.talentRepository.search({ AND: and }, orderBy, (page - 1) * pageSize, pageSize);
    return {
      items: items.map((t) => this.toSummary(t)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async regions() {
    return { regions: await this.talentRepository.findRegions() };
  }

  async myTalents(memberId: number) {
    return (await this.talentRepository.findByProvider(memberId)).map((t) => this.toSummary(t, memberId));
  }

  /** 비활성 재능은 소유자에게만 보인다 (다른 사람에게는 404) */
  async detail(id: number, viewerId?: number) {
    const talent = await this.talentRepository.findDetailById(id);
    if (!talent) throw new NotFoundException('재능을 찾을 수 없어요.');
    const isOwner = viewerId === talent.providerId;
    if (talent.status !== TalentStatus.ACTIVE && !isOwner) throw new NotFoundException('재능을 찾을 수 없어요.');
    return this.toDetail(talent, viewerId);
  }

  /** 날짜별 예약 가능 슬롯 */
  async availability(id: number, query: AvailabilityQuery, now = new Date()): Promise<TalentAvailabilityResponse> {
    const talent = await this.talentRepository.findDetailById(id);
    if (!talent || talent.status !== TalentStatus.ACTIVE) throw new NotFoundException('재능을 찾을 수 없어요.');

    const today = todayKst(now);
    const bookableUntil = addDays(today, BOOKING_WINDOW_DAYS);
    for (const d of [query.from, query.to]) {
      if (d && !isValidDateKey(d)) throw new BadRequestException(`존재하지 않는 날짜예요: ${d}`);
    }
    // 과거 날짜는 오늘부터, 예약 가능 기간 이후는 잘라낸다
    const from = query.from && query.from > today ? query.from : today;
    let to = query.to ?? addDays(from, DEFAULT_RANGE_DAYS);
    if (to > bookableUntil) to = bookableUntil;
    if (from > to) throw new BadRequestException('조회 기간이 올바르지 않거나 예약 가능 기간을 벗어났어요.');
    if (diffDays(from, to) + 1 > AVAILABILITY_MAX_RANGE_DAYS) {
      throw new BadRequestException(`일정은 한 번에 최대 ${AVAILABILITY_MAX_RANGE_DAYS}일까지 조회할 수 있어요.`);
    }

    const rangeStart = kstDateTimeToUtc(from, 0);
    const rangeEnd = kstDateTimeToUtc(addDays(to, 1), 0);
    const busy = await this.talentRepository.findBusyIntervals([talent.providerId], rangeStart, rangeEnd);

    return {
      talentId: talent.id,
      durationMinutes: talent.durationMinutes,
      timezone: SERVICE_TIMEZONE,
      from,
      to,
      bookableUntil,
      days: buildDaySlots({
        from,
        to,
        rules: talent.availability,
        blockedDates: new Set(talent.blockedDates.map((b) => dbDateToKey(b.date))),
        busy,
        duration: talent.durationMinutes,
        now,
      }),
    };
  }
}
