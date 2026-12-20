import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChallengeParticipantStatus, Prisma } from '@prisma/client';
import { ChallengeRepository, type ChallengeRow } from '../../repository/community/challenge.repository.js';
import { CommunityImageStorage } from './community-image.storage.js';
import { CommunityEvents } from './community.events.js';
import type { ChallengeListQuery, CheckInDTO, CreateChallengeDTO } from '../../domain/dto/challenge.dto.js';
import type { MyActivityQuery, MyChallengeQuery } from '../../domain/dto/community.dto.js';
import type {
  ChallengeDetailResponse,
  ChallengePageResponse,
  ChallengePhase,
  ChallengeProgressResponse,
  ChallengeSummaryResponse,
  CheckInPageResponse,
  CheckInResultResponse,
  MyChallengePageResponse,
} from '../../domain/response/challenge.response.js';
import { CHALLENGE_MAX_DAYS, CHALLENGE_MAX_START_AHEAD_DAYS, CHALLENGE_PAGE_SIZE, CHECKIN_PAGE_SIZE, POST_PAGE_SIZE } from '../../config/community.constants.js';
import { dateKeyToDbDate, dbDateToKey, diffDays, isValidDateKey, toKstIso, todayKst } from '../../common/util/kst-time.util.js';

/** 오늘(KST) 기준 단계 */
export function challengePhase(c: { startDate: Date; endDate: Date }, today = todayKst()): ChallengePhase {
  if (today < dbDateToKey(c.startDate)) return 'UPCOMING';
  if (today > dbDateToKey(c.endDate)) return 'ENDED';
  return 'ONGOING';
}

/** 진행률 = 인증 횟수 / 목표 × 100 (최대 100, 내림) — 서버에서만 계산 */
export const progressPercent = (count: number, target: number) => Math.min(100, Math.floor((count / Math.max(1, target)) * 100));

/**
 * 성장 챌린지 — 만들기·참여·탈퇴·하루 1회 인증·진행률
 * - "오늘"은 항상 서버 시간대(Asia/Seoul) 기준. 클라이언트가 보낸 날짜는 받지 않는다.
 * - Time Coin 을 지급하지 않는다.
 */
@Injectable()
export class ChallengeService {
  constructor(
    private readonly challengeRepository: ChallengeRepository,
    private readonly imageStorage: CommunityImageStorage,
    private readonly events: CommunityEvents,
  ) {}

  toSummary(c: ChallengeRow, today = todayKst()): ChallengeSummaryResponse {
    return {
      id: c.id,
      title: c.title,
      category: c.category,
      imageUrl: this.imageStorage.toPublicUrl(c.imageUrl),
      goal: c.goal,
      startDate: dbDateToKey(c.startDate),
      endDate: dbDateToKey(c.endDate),
      targetCount: c.targetCount,
      phase: challengePhase(c, today),
      participantCount: c._count.participants,
      isSample: c.isSample,
      creator: { id: c.creator.id, nickname: c.creator.memberNickname, profileImageUrl: c.creator.memberProfile },
    };
  }

  private async progressOf(c: ChallengeRow, participantId: number, today: string): Promise<ChallengeProgressResponse> {
    const dates = (await this.challengeRepository.findMyCheckInDates(participantId)).map((d) => dbDateToKey(d.checkInDate));
    const checkedInToday = dates.includes(today);
    return {
      checkInCount: dates.length,
      targetCount: c.targetCount,
      percent: progressPercent(dates.length, c.targetCount),
      checkedInToday,
      canCheckIn: challengePhase(c, today) === 'ONGOING' && !checkedInToday,
      dates,
    };
  }

  // ───────────── 조회 ─────────────

  async list(query: ChallengeListQuery): Promise<ChallengePageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? CHALLENGE_PAGE_SIZE;
    const today = todayKst();
    const t = dateKeyToDbDate(today);
    const and: Prisma.ChallengeWhereInput[] = [];
    const status = query.status ?? 'active';
    if (status === 'active') and.push({ endDate: { gte: t } });
    if (status === 'upcoming') and.push({ startDate: { gt: t } });
    if (status === 'ongoing') and.push({ startDate: { lte: t }, endDate: { gte: t } });
    if (status === 'ended') and.push({ endDate: { lt: t } });
    if (query.category) and.push({ category: query.category });
    const orderBy: Prisma.ChallengeOrderByWithRelationInput[] =
      query.sort === 'popular' ? [{ participants: { _count: 'desc' } }, { startDate: 'asc' }, { id: 'desc' }] : [{ startDate: 'desc' }, { id: 'desc' }];
    const { items, total } = await this.challengeRepository.findPage({ AND: and }, orderBy, (page - 1) * pageSize, pageSize);
    return { items: items.map((c) => this.toSummary(c, today)), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  private async get(id: number) {
    const c = await this.challengeRepository.findById(id);
    if (!c) throw new NotFoundException('챌린지를 찾을 수 없어요.');
    return c;
  }

  async detail(id: number, viewerId?: number): Promise<ChallengeDetailResponse> {
    const c = await this.get(id);
    const today = todayKst();
    const p = viewerId ? await this.challengeRepository.findParticipant(id, viewerId) : null;
    const joined = p?.status === ChallengeParticipantStatus.ACTIVE;
    return Object.assign(this.toSummary(c, today), {
      description: c.description,
      certMethod: c.certMethod,
      today,
      joined,
      isCreator: viewerId === c.creatorId,
      progress: joined && p ? await this.progressOf(c, p.id, today) : null,
    });
  }

  async checkIns(id: number, query: MyActivityQuery): Promise<CheckInPageResponse> {
    await this.get(id);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? CHECKIN_PAGE_SIZE;
    const { items, total } = await this.challengeRepository.findCheckIns(id, (page - 1) * pageSize, pageSize);
    return {
      items: items.map((ci) => ({
        id: ci.id,
        date: dbDateToKey(ci.checkInDate),
        content: ci.content,
        imageUrl: this.imageStorage.toPublicUrl(ci.imageUrl),
        author: { id: ci.participant.member.id, nickname: ci.participant.member.memberNickname, profileImageUrl: ci.participant.member.memberProfile },
        createdAt: toKstIso(ci.createdAt),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  // ───────────── 만들기·참여 ─────────────

  async create(memberId: number, dto: CreateChallengeDTO): Promise<ChallengeDetailResponse> {
    for (const k of [dto.startDate, dto.endDate]) if (!isValidDateKey(k)) throw new BadRequestException(`존재하지 않는 날짜예요: ${k}`);
    const today = todayKst();
    if (dto.startDate < today) throw new BadRequestException('시작일은 오늘 이후로 정해 주세요.');
    if (dto.endDate < dto.startDate) throw new BadRequestException('종료일은 시작일 이후여야 해요.');
    if (diffDays(today, dto.startDate) > CHALLENGE_MAX_START_AHEAD_DAYS) throw new BadRequestException(`시작일은 ${CHALLENGE_MAX_START_AHEAD_DAYS}일 이내로 정해 주세요.`);
    const days = diffDays(dto.startDate, dto.endDate) + 1;
    if (days > CHALLENGE_MAX_DAYS) throw new BadRequestException(`챌린지 기간은 최대 ${CHALLENGE_MAX_DAYS}일이에요.`);
    if (dto.targetCount > days) throw new BadRequestException(`하루 1회 인증이라 목표 횟수는 기간(${days}일)보다 클 수 없어요.`);

    let imageUrl: string | null = null;
    if (dto.imageId) {
      imageUrl = await this.challengeRepository.takePendingImage(memberId, dto.imageId);
      if (!imageUrl) throw new BadRequestException('사용할 수 없는 이미지예요. 다시 업로드해 주세요.');
    }
    const c = await this.challengeRepository.create(memberId, {
      title: dto.title,
      category: dto.category,
      description: dto.description,
      goal: dto.goal,
      certMethod: dto.certMethod,
      startDate: dateKeyToDbDate(dto.startDate),
      endDate: dateKeyToDbDate(dto.endDate),
      targetCount: dto.targetCount,
      imageUrl,
    });
    return this.detail(c.id, memberId);
  }

  async join(id: number, memberId: number) {
    const c = await this.get(id);
    if (challengePhase(c) === 'ENDED') throw new BadRequestException('종료된 챌린지에는 참여할 수 없어요.');
    const p = await this.challengeRepository.findParticipant(id, memberId);
    if (p?.status === ChallengeParticipantStatus.ACTIVE) throw new ConflictException('이미 참여 중인 챌린지예요.');
    await this.challengeRepository.join(id, memberId);
    this.events.emit('challenge.updated', { challengeId: id, memberIds: [memberId] });
    return this.detail(id, memberId);
  }

  async withdraw(id: number, memberId: number) {
    await this.get(id);
    const p = await this.challengeRepository.findParticipant(id, memberId);
    if (p?.status !== ChallengeParticipantStatus.ACTIVE) throw new NotFoundException('참여 중인 챌린지가 아니에요.');
    await this.challengeRepository.withdraw(p.id);
    this.events.emit('challenge.updated', { challengeId: id, memberIds: [memberId] });
    return this.detail(id, memberId);
  }

  /**
   * 오늘의 인증 — 날짜는 서버가 정한다 (KST 오늘)
   *  1) 참여 중인지  2) 기간 안인지(시작 전·종료 후 불가)  3) 오늘 이미 했는지
   *  3) 은 먼저 조회로 안내하고, 동시 요청은 UNIQUE(participantId, checkInDate) 위반(P2002)을 409 로 바꿔 막는다.
   */
  async checkIn(id: number, memberId: number, dto: CheckInDTO): Promise<CheckInResultResponse> {
    const c = await this.get(id);
    const today = todayKst();
    const p = await this.challengeRepository.findParticipant(id, memberId);
    if (p?.status !== ChallengeParticipantStatus.ACTIVE) throw new BadRequestException('챌린지에 참여한 뒤 인증할 수 있어요.');
    const phase = challengePhase(c, today);
    if (phase === 'UPCOMING') throw new BadRequestException('챌린지 시작일부터 인증할 수 있어요.');
    if (phase === 'ENDED') throw new BadRequestException('종료된 챌린지는 인증할 수 없어요.');
    const date = dateKeyToDbDate(today);
    if (await this.challengeRepository.hasCheckIn(p.id, date)) throw new ConflictException('오늘은 이미 인증했어요. 내일 다시 만나요!');

    let imageUrl: string | null = null;
    if (dto.imageId) {
      imageUrl = await this.challengeRepository.takePendingImage(memberId, dto.imageId);
      if (!imageUrl) throw new BadRequestException('사용할 수 없는 이미지예요. 다시 업로드해 주세요.');
    }
    let ci;
    try {
      ci = await this.challengeRepository.createCheckIn(p.id, date, dto.content, imageUrl);
    } catch (e) {
      if (imageUrl) await this.imageStorage.remove(imageUrl);
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('오늘은 이미 인증했어요. 내일 다시 만나요!');
      throw e;
    }
    this.events.emit('challenge.updated', { challengeId: id, memberIds: [memberId] }); // 저장 성공 후
    return {
      checkIn: {
        id: ci.id,
        date: today,
        content: ci.content,
        imageUrl: this.imageStorage.toPublicUrl(ci.imageUrl),
        author: { id: ci.participant.member.id, nickname: ci.participant.member.memberNickname, profileImageUrl: ci.participant.member.memberProfile },
        createdAt: toKstIso(ci.createdAt),
      },
      progress: await this.progressOf(c, p.id, today),
    };
  }

  async myChallenges(memberId: number, query: MyChallengeQuery): Promise<MyChallengePageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? POST_PAGE_SIZE;
    const today = todayKst();
    const { items, total } = await this.challengeRepository.findMine(memberId, (page - 1) * pageSize, pageSize, query.state && { state: query.state, today: dateKeyToDbDate(today) });
    return {
      items: items.map((c) => {
        const count = c.participants[0]?._count.checkIns ?? 0;
        return Object.assign(this.toSummary(c, today), { checkInCount: count, percent: progressPercent(count, c.targetCount) });
      }),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}
