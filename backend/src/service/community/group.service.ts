import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MeetingType, StudyGroupStatus, StudyJoinPolicy, StudyMemberRole, StudyMemberStatus, type Prisma, type StudyGroup } from '@prisma/client';
import { GroupRepository, type GroupWithDetail, type GroupWithSummary } from '../../repository/community/group.repository.js';
import { CommunityImageStorage } from './community-image.storage.js';
import { CommunityEvents } from './community.events.js';
import type { CreateGroupDTO, GroupListQuery, JoinGroupDTO, UpdateGroupDTO } from '../../domain/dto/group.dto.js';
import type { MyGroupQuery } from '../../domain/dto/community.dto.js';
import type { GroupDetailResponse, GroupPageResponse, GroupSummaryResponse, MyGroupPageResponse, MyGroupStatus } from '../../domain/response/group.response.js';
import { GROUP_MAX_DURATION_DAYS, GROUP_MAX_START_AHEAD_DAYS, GROUP_PAGE_SIZE, POST_PAGE_SIZE } from '../../config/community.constants.js';
import { dateKeyToDbDate, dbDateToKey, diffDays, isValidDateKey, toKstIso, todayKst } from '../../common/util/kst-time.util.js';

type DatedGroup = Pick<StudyGroup, 'status' | 'startDate' | 'endDate' | 'recruitUntil'>;

/**
 * 화면용 상태 = 저장된 상태 + 오늘 날짜(KST)
 *  - 종료일이 지나면 COMPLETED, 시작일이 되면 IN_PROGRESS
 *  - 모집 마감일이 지나면 CLOSED (모임장이 직접 마감하지 않아도)
 * 날짜 판단은 항상 서버 시간대(Asia/Seoul) 기준이다.
 */
export function displayStatus(g: DatedGroup, today = todayKst()): StudyGroupStatus {
  if (g.status === StudyGroupStatus.CANCELLED || g.status === StudyGroupStatus.COMPLETED) return g.status;
  if (today > dbDateToKey(g.endDate)) return StudyGroupStatus.COMPLETED;
  if (today >= dbDateToKey(g.startDate)) return StudyGroupStatus.IN_PROGRESS;
  if (g.status === StudyGroupStatus.CLOSED || today > dbDateToKey(g.recruitUntil)) return StudyGroupStatus.CLOSED;
  return StudyGroupStatus.RECRUITING;
}

/**
 * 스터디·모임 서비스 — 만들기·수정·참여 신청/취소/나가기·수락/거절·마감/종료
 * - 모임장·신청자 ID 는 JWT 에서만 받는다.
 * - 1:1 거래 채팅을 그룹 채팅으로 확장하지 않는다. (모임 안내는 상세 화면의 일정·소개로만)
 * - Time Coin 과 무관하다.
 */
@Injectable()
export class GroupService {
  constructor(
    private readonly groupRepository: GroupRepository,
    private readonly imageStorage: CommunityImageStorage,
    private readonly events: CommunityEvents,
  ) {}

  /** 커밋 후 관련 회원에게 "모임 상태가 바뀜" 신호 (내용은 각자 REST 로 다시 읽는다) */
  private notify(groupId: number, memberIds: number[]) {
    this.events.emit('group.updated', { groupId, memberIds });
  }

  // ───────────────────────── 변환 ─────────────────────────

  toSummary(g: GroupWithSummary, today = todayKst()): GroupSummaryResponse {
    const status = displayStatus(g, today);
    const memberCount = g._count.members;
    return {
      id: g.id,
      title: g.title,
      category: g.category,
      imageUrl: this.imageStorage.toPublicUrl(g.imageUrl),
      summary: g.summary,
      maxMembers: g.maxMembers,
      memberCount,
      meetingType: g.meetingType,
      location: g.location,
      startDate: dbDateToKey(g.startDate),
      endDate: dbDateToKey(g.endDate),
      recruitUntil: dbDateToKey(g.recruitUntil),
      schedule: g.schedule,
      joinPolicy: g.joinPolicy,
      status,
      recruiting: status === StudyGroupStatus.RECRUITING && memberCount < g.maxMembers,
      owner: { id: g.owner.id, nickname: g.owner.memberNickname, profileImageUrl: g.owner.memberProfile },
      createdAt: toKstIso(g.createdAt),
    };
  }

  private toDetail(g: GroupWithDetail, viewerId?: number): GroupDetailResponse {
    const isOwner = viewerId === g.ownerId;
    const mine = viewerId ? g.members.find((m) => m.memberId === viewerId) : undefined;
    const myStatus: MyGroupStatus = isOwner ? 'OWNER' : (mine?.status ?? 'NONE');
    const author = (m: GroupWithDetail['members'][number]) => ({ id: m.member.id, nickname: m.member.memberNickname, profileImageUrl: m.member.memberProfile });
    return Object.assign(this.toSummary(g), {
      description: g.description,
      goal: g.goal,
      target: g.target,
      members: g.members.filter((m) => m.status === StudyMemberStatus.APPROVED).map((m) => ({ ...author(m), role: m.role })),
      myStatus,
      isOwner,
      // 신청 한마디는 모임장에게만 보인다
      applicants: isOwner
        ? g.members.filter((m) => m.status === StudyMemberStatus.PENDING).map((m) => ({ ...author(m), message: m.message, appliedAt: toKstIso(m.joinedAt) }))
        : [],
    });
  }

  // ───────────────────────── 검증 ─────────────────────────

  /** 날짜 규칙: 오늘 ≤ 모집 마감 ≤ 시작 ≤ 종료, 시작은 180일 이내, 기간은 1년 이내 */
  private validateDates(d: { startDate: string; endDate: string; recruitUntil: string }, checkFuture: boolean) {
    for (const k of [d.startDate, d.endDate, d.recruitUntil]) {
      if (!isValidDateKey(k)) throw new BadRequestException(`존재하지 않는 날짜예요: ${k}`);
    }
    const today = todayKst();
    if (checkFuture && d.recruitUntil < today) throw new BadRequestException('모집 마감일은 오늘 이후로 정해 주세요.');
    if (checkFuture && d.startDate <= today) throw new BadRequestException('시작일은 내일 이후로 정해 주세요.');
    if (d.recruitUntil > d.startDate) throw new BadRequestException('모집 마감일은 시작일 이전이어야 해요.');
    if (d.endDate < d.startDate) throw new BadRequestException('종료일은 시작일 이후여야 해요.');
    if (diffDays(today, d.startDate) > GROUP_MAX_START_AHEAD_DAYS) throw new BadRequestException(`시작일은 ${GROUP_MAX_START_AHEAD_DAYS}일 이내로 정해 주세요.`);
    if (diffDays(d.startDate, d.endDate) > GROUP_MAX_DURATION_DAYS) throw new BadRequestException('모임 기간은 최대 1년이에요.');
  }

  private normalizeLocation(meetingType: MeetingType, location: string | null | undefined) {
    if (meetingType === MeetingType.ONLINE) return null;
    if (!location) throw new BadRequestException('오프라인 모임은 지역을 입력해 주세요.');
    return location;
  }

  private async resolveImage(memberId: number, imageId: number | undefined) {
    if (!imageId) return undefined;
    const path = await this.groupRepository.takePendingImage(memberId, imageId);
    if (!path) throw new BadRequestException('사용할 수 없는 이미지예요. 다시 업로드해 주세요.');
    return path;
  }

  // ───────────────────────── 조회 ─────────────────────────

  async list(query: GroupListQuery): Promise<GroupPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? GROUP_PAGE_SIZE;
    const today = todayKst();
    const and: Prisma.StudyGroupWhereInput[] = [];
    if (query.q) and.push({ OR: [{ title: { contains: query.q } }, { summary: { contains: query.q } }] });
    if (query.category) and.push({ category: query.category });
    if (query.meetingType) and.push({ meetingType: { in: [query.meetingType, MeetingType.BOTH] } });
    if (query.status === 'recruiting') {
      and.push({ status: StudyGroupStatus.RECRUITING, recruitUntil: { gte: dateKeyToDbDate(today) }, startDate: { gt: dateKeyToDbDate(today) } });
    }
    const orderBy: Prisma.StudyGroupOrderByWithRelationInput[] =
      query.status === 'recruiting' ? [{ recruitUntil: 'asc' }, { id: 'desc' }] : [{ createdAt: 'desc' }, { id: 'desc' }];
    const { items, total } = await this.groupRepository.findPage({ AND: and }, orderBy, (page - 1) * pageSize, pageSize);
    return { items: items.map((g) => this.toSummary(g, today)), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async detail(id: number, viewerId?: number): Promise<GroupDetailResponse> {
    const g = await this.groupRepository.findDetail(id);
    if (!g) throw new NotFoundException('모임을 찾을 수 없어요.');
    return this.toDetail(g, viewerId);
  }

  // ───────────────────────── 만들기·수정 ─────────────────────────

  async create(memberId: number, dto: CreateGroupDTO): Promise<GroupDetailResponse> {
    this.validateDates(dto, true);
    const location = this.normalizeLocation(dto.meetingType, dto.location);
    const imageUrl = (await this.resolveImage(memberId, dto.imageId)) ?? null;
    const group = await this.groupRepository.create(memberId, {
      title: dto.title,
      category: dto.category,
      summary: dto.summary,
      description: dto.description,
      goal: dto.goal,
      target: dto.target ?? null,
      maxMembers: dto.maxMembers,
      meetingType: dto.meetingType,
      location,
      startDate: dateKeyToDbDate(dto.startDate),
      endDate: dateKeyToDbDate(dto.endDate),
      recruitUntil: dateKeyToDbDate(dto.recruitUntil),
      schedule: dto.schedule,
      joinPolicy: dto.joinPolicy,
      imageUrl,
    });
    return this.detail(group.id, memberId);
  }

  private async getOwned(id: number, memberId: number) {
    const g = await this.groupRepository.findDetail(id);
    if (!g) throw new NotFoundException('모임을 찾을 수 없어요.');
    if (g.ownerId !== memberId) throw new ForbiddenException('모임장만 할 수 있어요.');
    return g;
  }

  async update(id: number, memberId: number, dto: UpdateGroupDTO): Promise<GroupDetailResponse> {
    const g = await this.getOwned(id, memberId);
    const status = displayStatus(g);
    if (status === StudyGroupStatus.COMPLETED || status === StudyGroupStatus.CANCELLED) throw new BadRequestException('종료된 모임은 수정할 수 없어요.');

    const dates = {
      startDate: dto.startDate ?? dbDateToKey(g.startDate),
      endDate: dto.endDate ?? dbDateToKey(g.endDate),
      recruitUntil: dto.recruitUntil ?? dbDateToKey(g.recruitUntil),
    };
    if (dto.startDate || dto.endDate || dto.recruitUntil) {
      // 이미 시작한 모임은 시작일을 바꿀 수 없다
      if (dto.startDate && status === StudyGroupStatus.IN_PROGRESS) throw new BadRequestException('진행 중인 모임은 시작일을 바꿀 수 없어요.');
      this.validateDates(dates, !!(dto.startDate || dto.recruitUntil));
    }
    if (dto.maxMembers !== undefined && dto.maxMembers < g._count.members) {
      throw new BadRequestException(`정원은 현재 참여 인원(${g._count.members}명)보다 적게 줄일 수 없어요.`);
    }
    const meetingType = dto.meetingType ?? g.meetingType;
    const location = dto.meetingType !== undefined || dto.location !== undefined ? this.normalizeLocation(meetingType, dto.location ?? g.location) : undefined;
    const imageUrl = await this.resolveImage(memberId, dto.imageId);

    await this.groupRepository.update(id, {
      ...(dto.title !== undefined && { title: dto.title }),
      ...(dto.category !== undefined && { category: dto.category }),
      ...(dto.summary !== undefined && { summary: dto.summary }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.goal !== undefined && { goal: dto.goal }),
      ...(dto.target !== undefined && { target: dto.target }),
      ...(dto.maxMembers !== undefined && { maxMembers: dto.maxMembers }),
      ...(dto.meetingType !== undefined && { meetingType }),
      ...(location !== undefined && { location }),
      ...(dto.schedule !== undefined && { schedule: dto.schedule }),
      ...(dto.joinPolicy !== undefined && { joinPolicy: dto.joinPolicy }),
      ...(dto.startDate !== undefined && { startDate: dateKeyToDbDate(dates.startDate) }),
      ...(dto.endDate !== undefined && { endDate: dateKeyToDbDate(dates.endDate) }),
      ...(dto.recruitUntil !== undefined && { recruitUntil: dateKeyToDbDate(dates.recruitUntil) }),
      ...(imageUrl !== undefined && { imageUrl }),
    });
    if (imageUrl !== undefined && g.imageUrl) await this.imageStorage.remove(g.imageUrl);
    this.notify(id, [memberId, ...g.members.map((m) => m.memberId)]);
    return this.detail(id, memberId);
  }

  // ───────────────────────── 참여 (트랜잭션 + 행 잠금) ─────────────────────────

  /**
   * 참여 신청
   *  1) 모임 행을 FOR UPDATE 로 잠근다 → 같은 모임의 다른 신청·승인은 이 트랜잭션이 끝날 때까지 대기
   *  2) 잠근 상태에서 APPROVED 인원을 다시 센다
   *  3) 즉시 참여면 자리가 있을 때만 APPROVED, 승인제면 PENDING (자리는 승인 때 다시 확인)
   */
  async join(groupId: number, memberId: number, dto: JoinGroupDTO) {
    const r = await this.groupRepository.transaction(async (tx) => {
      const g = await this.groupRepository.lockGroup(tx, groupId);
      if (!g) throw new NotFoundException('모임을 찾을 수 없어요.');
      if (g.ownerId === memberId) throw new BadRequestException('모임장은 이미 참여 중이에요.');
      if (displayStatus(g) !== StudyGroupStatus.RECRUITING) throw new ConflictException('모집이 마감된 모임이에요.');

      const existing = await this.groupRepository.findMembership(groupId, memberId, tx);
      if (existing?.status === StudyMemberStatus.APPROVED) throw new ConflictException('이미 참여 중인 모임이에요.');
      if (existing?.status === StudyMemberStatus.PENDING) throw new ConflictException('이미 참여 신청을 했어요. 모임장의 승인을 기다려 주세요.');
      if (existing?.status === StudyMemberStatus.REJECTED) throw new ConflictException('모임장이 거절한 신청은 다시 할 수 없어요.');

      const approved = await this.groupRepository.countApproved(tx, groupId);
      if (approved >= g.maxMembers) throw new ConflictException('정원이 가득 찼어요.');

      const status = g.joinPolicy === StudyJoinPolicy.INSTANT ? StudyMemberStatus.APPROVED : StudyMemberStatus.PENDING;
      await this.groupRepository.upsertMembership(tx, groupId, memberId, status, dto.message ?? null);
      return { groupId, status, ownerId: g.ownerId };
    });
    this.notify(groupId, [r.ownerId, memberId]); // 트랜잭션 커밋 후
    this.events.emit('notify.group', { groupId, actorId: memberId, action: 'join', targetId: memberId });
    return r;
  }

  /** 신청 취소(PENDING) 또는 나가기(APPROVED) — 모임장은 나갈 수 없다 */
  async leave(groupId: number, memberId: number) {
    const g = await this.groupRepository.findDetail(groupId);
    if (!g) throw new NotFoundException('모임을 찾을 수 없어요.');
    if (g.ownerId === memberId) throw new BadRequestException('모임장은 모임을 나갈 수 없어요. 모집 마감이나 종료를 이용해 주세요.');
    const m = await this.groupRepository.findMembership(groupId, memberId);
    if (!m || (m.status !== StudyMemberStatus.PENDING && m.status !== StudyMemberStatus.APPROVED)) throw new NotFoundException('참여 중이거나 신청한 모임이 아니에요.');
    if (displayStatus(g) === StudyGroupStatus.COMPLETED) throw new BadRequestException('종료된 모임이에요.');
    await this.groupRepository.setMemberStatus(m.id, StudyMemberStatus.WITHDRAWN);
    this.notify(groupId, [g.ownerId, memberId]);
    return { groupId, status: StudyMemberStatus.WITHDRAWN, previous: m.status, ownerId: g.ownerId };
  }

  /** 모임장: 신청 수락 — 잠금 후 인원 재확인 */
  async approve(groupId: number, ownerId: number, targetId: number) {
    const r = await this.groupRepository.transaction(async (tx) => {
      const g = await this.groupRepository.lockGroup(tx, groupId);
      if (!g) throw new NotFoundException('모임을 찾을 수 없어요.');
      if (g.ownerId !== ownerId) throw new ForbiddenException('모임장만 할 수 있어요.');
      const status = displayStatus(g);
      if (status !== StudyGroupStatus.RECRUITING && status !== StudyGroupStatus.CLOSED) throw new BadRequestException('이미 시작했거나 종료된 모임이에요.');
      if (g.status !== StudyGroupStatus.RECRUITING) throw new BadRequestException('모집을 마감한 모임이에요.');
      const m = await this.groupRepository.findMembership(groupId, targetId, tx);
      if (!m || m.status !== StudyMemberStatus.PENDING) throw new ConflictException('대기 중인 신청이 아니에요.');
      const approved = await this.groupRepository.countApproved(tx, groupId);
      if (approved >= g.maxMembers) throw new ConflictException('정원이 가득 차서 더 수락할 수 없어요.');
      await this.groupRepository.setMemberStatus(m.id, StudyMemberStatus.APPROVED, tx);
      return { groupId, memberId: targetId, status: StudyMemberStatus.APPROVED };
    });
    this.notify(groupId, [ownerId, targetId]);
    this.events.emit('notify.group', { groupId, actorId: ownerId, action: 'approve', targetId });
    return r;
  }

  async reject(groupId: number, ownerId: number, targetId: number) {
    const r = await this.groupRepository.transaction(async (tx) => {
      const g = await this.groupRepository.lockGroup(tx, groupId);
      if (!g) throw new NotFoundException('모임을 찾을 수 없어요.');
      if (g.ownerId !== ownerId) throw new ForbiddenException('모임장만 할 수 있어요.');
      const m = await this.groupRepository.findMembership(groupId, targetId, tx);
      if (!m || m.status !== StudyMemberStatus.PENDING) throw new ConflictException('대기 중인 신청이 아니에요.');
      await this.groupRepository.setMemberStatus(m.id, StudyMemberStatus.REJECTED, tx);
      return { groupId, memberId: targetId, status: StudyMemberStatus.REJECTED };
    });
    this.notify(groupId, [ownerId, targetId]);
    this.events.emit('notify.group', { groupId, actorId: ownerId, action: 'reject', targetId });
    return r;
  }

  /** 모임장: 모집 마감 (대기 중 신청은 거절 처리) */
  async close(groupId: number, ownerId: number) {
    return this.changeStatus(groupId, ownerId, StudyGroupStatus.CLOSED);
  }

  /** 모임장: 모임 종료 */
  async complete(groupId: number, ownerId: number) {
    return this.changeStatus(groupId, ownerId, StudyGroupStatus.COMPLETED);
  }

  private async changeStatus(groupId: number, ownerId: number, next: StudyGroupStatus) {
    const { result, memberIds } = await this.groupRepository.transaction(async (tx) => {
      const g = await this.groupRepository.lockGroup(tx, groupId);
      if (!g) throw new NotFoundException('모임을 찾을 수 없어요.');
      if (g.ownerId !== ownerId) throw new ForbiddenException('모임장만 할 수 있어요.');
      if (g.status === StudyGroupStatus.COMPLETED || g.status === StudyGroupStatus.CANCELLED) throw new BadRequestException('이미 종료된 모임이에요.');
      if (next === StudyGroupStatus.CLOSED && g.status !== StudyGroupStatus.RECRUITING) throw new BadRequestException('모집 중인 모임만 마감할 수 있어요.');
      const memberIds = await this.groupRepository.findActiveMemberIds(tx, groupId); // 알림 대상 (거절되는 대기자 포함)
      await this.groupRepository.setGroupStatus(tx, groupId, next);
      const { count } = await this.groupRepository.rejectPending(tx, groupId);
      return { result: { groupId, status: next, rejectedPending: count }, memberIds };
    });
    this.notify(groupId, memberIds);
    this.events.emit('notify.group', { groupId, actorId: ownerId, action: next === StudyGroupStatus.CLOSED ? 'close' : 'complete', memberIds });
    return result;
  }

  // ───────────────────────── 내 활동 ─────────────────────────

  async myGroups(memberId: number, query: MyGroupQuery): Promise<MyGroupPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? POST_PAGE_SIZE;
    const today = todayKst();
    const { items, total } = await this.groupRepository.findMine(memberId, (page - 1) * pageSize, pageSize, query.role);
    return {
      items: items.map((g) => {
        const mine = g.members[0];
        const myStatus: MyGroupStatus = mine?.role === StudyMemberRole.OWNER ? 'OWNER' : (mine?.status ?? 'NONE');
        return Object.assign(this.toSummary(g, today), { myStatus });
      }),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}
