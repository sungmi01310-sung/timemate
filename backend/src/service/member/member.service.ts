import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MemberCategoryKind, Prisma, ProfileVisibility } from '@prisma/client';
import { MemberRepository, type CreateLocalMemberInput, type MemberWithProfile } from '../../repository/member/member.repository.js';
import type { OnboardingDTO, UpdateMemberDTO, UpdateProfileDTO, UpdateSettingsDTO } from '../../domain/dto/member.dto.js';
import { RedisService } from '../redis/redis.service.js';
import { toKstIso } from '../../common/util/kst-time.util.js';
import type { UploadedImageFile } from '../../type/upload.type.js';
import { MediaStorage } from '../upload/media-storage.service.js';
import { FILE_REF } from '../../config/upload.constants.js';
import type { MemberResponse, MemberSettingsResponse } from '../../domain/response/member.response.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NOTIFICATION_PREF_KEYS, readNotificationPrefs } from '../../config/notification.constants.js';
import { WalletService } from '../wallet/wallet.service.js';

/**
 * 회원 데이터 관리 (학원 MemberService 패턴)
 * - 예외 처리, 비즈니스 규칙, 응답 변환(민감정보 제거)을 담당한다.
 */
@Injectable()
export class MemberService {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly prisma: PrismaService,
    private readonly walletService: WalletService,
    private readonly profileImages: MediaStorage,
    private readonly redis: RedisService,
  ) {}

  /** Prisma 엔티티 → 응답 DTO (비밀번호·토큰 등은 애초에 포함되지 않음) */
  static toResponse(member: MemberWithProfile): MemberResponse {
    return {
      id: member.id,
      memberEmail: member.memberEmail,
      memberName: member.memberName,
      memberNickname: member.memberNickname,
      memberProfile: member.memberProfile,
      memberIntroduction: member.memberIntroduction,
      memberRole: member.memberRole,
      memberStatus: member.memberStatus,
      marketingAgreed: member.marketingAgreed,
      onboardingCompleted: member.onboardingCompleted,
      interests: member.categories.filter((c) => c.kind === MemberCategoryKind.INTEREST).map((c) => c.category),
      offerCategories: member.categories.filter((c) => c.kind === MemberCategoryKind.OFFER).map((c) => c.category),
      skills: member.skills.map((s) => s.name),
      offerIntroduction: member.offerIntroduction,
      learnCategories: member.categories.filter((c) => c.kind === MemberCategoryKind.LEARN).map((c) => c.category),
      region: member.region,
      meetingPreference: member.meetingPreference,
      memberCreatedAt: member.memberCreatedAt,
      emailVerified: member.emailVerifiedAt !== null,
    };
  }

  async isEmailAvailable(memberEmail: string) {
    return !(await this.memberRepository.existsByEmail(memberEmail));
  }

  async isNicknameAvailable(memberNickname: string, excludeId?: number) {
    return !(await this.memberRepository.existsByNickname(memberNickname, excludeId));
  }

  /**
   * LOCAL 회원 생성
   * 1차: 사전 중복 검사 (친절한 메시지)
   * 2차: DB Unique 제약조건 (동시에 같은 이메일로 가입하는 경우 P2002 → 409)
   */
  async createLocalMember(input: CreateLocalMemberInput): Promise<MemberResponse> {
    if (await this.memberRepository.existsByEmail(input.memberEmail)) {
      throw new ConflictException('이미 가입된 이메일입니다.');
    }
    if (await this.memberRepository.existsByNickname(input.memberNickname)) {
      throw new ConflictException('이미 사용 중인 닉네임입니다.');
    }
    try {
      // 회원 생성 + 지갑 생성 + 초기 코인 지급을 하나의 트랜잭션으로 (중간 실패 시 가입 자체가 롤백)
      const created = await this.prisma.$transaction(async (tx) => {
        const member = await this.memberRepository.createLocalMember(input, tx);
        await this.walletService.grantInitial(tx, member.id);
        return member;
      });
      return MemberService.toResponse(created);
    } catch (error) {
      throw this.translateUniqueError(error);
    }
  }

  async getMe(id: number): Promise<MemberResponse> {
    const member = await this.memberRepository.findProfileById(id);
    if (!member) throw new NotFoundException('회원을 찾을 수 없습니다.');
    return MemberService.toResponse(member);
  }

  async updateMe(id: number, dto: UpdateMemberDTO): Promise<MemberResponse> {
    if (dto.memberNickname && !(await this.isNicknameAvailable(dto.memberNickname, id))) {
      throw new ConflictException('이미 사용 중인 닉네임입니다.');
    }
    try {
      const updated = await this.memberRepository.updateProfile(id, {
        ...(dto.memberName !== undefined ? { memberName: dto.memberName } : {}),
        ...(dto.memberNickname !== undefined ? { memberNickname: dto.memberNickname } : {}),
        ...(dto.memberIntroduction !== undefined ? { memberIntroduction: dto.memberIntroduction || null } : {}),
      });
      return MemberService.toResponse(updated);
    } catch (error) {
      throw this.translateUniqueError(error);
    }
  }

  async saveOnboarding(id: number, dto: OnboardingDTO): Promise<MemberResponse> {
    const updated = await this.memberRepository.replaceOnboarding(id, dto);
    return MemberService.toResponse(updated);
  }

  /** 마이페이지 프로필 관리 — 보낸 값으로 전체 교체 (카테고리·키워드 포함, 한 트랜잭션) */
  async updateProfile(id: number, dto: UpdateProfileDTO): Promise<MemberResponse> {
    if (!(await this.isNicknameAvailable(dto.memberNickname, id))) throw new ConflictException('이미 사용 중인 닉네임입니다.');
    try {
      return MemberService.toResponse(await this.memberRepository.replaceProfile(id, dto));
    } catch (error) {
      throw this.translateUniqueError(error);
    }
  }

  /**
   * 프로필 이미지 교체 — 새 파일 연결(또는 저장) → DB 반영 → 이전 파일 삭제 (DB 실패 시 새 파일 연결을 푼다 → 정리 작업이 삭제)
   * STEP 16 — fileId: 직접 업로드로 검증된 파일 / 없으면 기존 multipart 파일을 같은 규칙(디코딩·재인코딩·EXIF 제거)으로 저장
   */
  async replaceProfileImage(id: number, file: UploadedImageFile | undefined, fileId?: string): Promise<MemberResponse> {
    const before = await this.memberRepository.findProfileById(id);
    if (!before) throw new NotFoundException('회원을 찾을 수 없습니다.');
    const stored = fileId
      ? await this.profileImages.claim(id, fileId, ['PROFILE'], FILE_REF.MEMBER_PROFILE, id)
      : await this.profileImages.saveDirect(id, 'PROFILE', file, FILE_REF.MEMBER_PROFILE, id);
    let updated: MemberWithProfile;
    try {
      updated = await this.memberRepository.updateProfile(id, { memberProfile: stored });
    } catch (e) {
      await this.profileImages.unclaim(stored);
      throw e;
    }
    await this.profileImages.remove(before.memberProfile);
    return MemberService.toResponse(updated);
  }

  async removeProfileImage(id: number): Promise<MemberResponse> {
    const before = await this.memberRepository.findProfileById(id);
    if (!before) throw new NotFoundException('회원을 찾을 수 없습니다.');
    const updated = await this.memberRepository.updateProfile(id, { memberProfile: null });
    await this.profileImages.remove(before.memberProfile);
    return MemberService.toResponse(updated);
  }

  /* ── 계정 설정 (STEP 10) ── */

  async getSettings(id: number): Promise<MemberSettingsResponse> {
    const [m, hash, activeSessions] = await Promise.all([
      this.prisma.member.findUnique({
        where: { id },
        select: { memberEmail: true, memberName: true, marketingAgreed: true, memberCreatedAt: true, preference: true },
      }),
      this.memberRepository.findLocalPasswordById(id),
      this.redis.countRefreshSessions(id),
    ]);
    if (!m) throw new NotFoundException('회원을 찾을 수 없습니다.');
    return {
      memberEmail: m.memberEmail,
      memberName: m.memberName,
      hasPassword: hash !== null,
      profileVisibility: m.preference?.profileVisibility ?? ProfileVisibility.PUBLIC,
      // 저장된 값이 없으면 모두 켜짐 (STEP 10 의 trade 값은 booking·coin 기본값으로 이어받음)
      notificationPreferences: readNotificationPrefs(m.preference?.notificationPreferences),
      marketingAgreed: m.marketingAgreed,
      activeSessions,
      joinedAt: toKstIso(m.memberCreatedAt),
    };
  }

  async updateSettings(id: number, dto: UpdateSettingsDTO): Promise<MemberSettingsResponse> {
    const pref: Prisma.MemberPreferenceUpdateInput = {};
    if (dto.profileVisibility) pref.profileVisibility = dto.profileVisibility;
    if (dto.notificationPreferences) {
      const cur = await this.prisma.memberPreference.findUnique({ where: { memberId: id }, select: { notificationPreferences: true } });
      const next = readNotificationPrefs(cur?.notificationPreferences);
      for (const key of NOTIFICATION_PREF_KEYS) {
        const v = dto.notificationPreferences[key];
        if (typeof v === 'boolean') next[key] = v;
      }
      pref.notificationPreferences = { ...next };
    }
    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(pref).length) {
        await tx.memberPreference.upsert({
          where: { memberId: id },
          create: { memberId: id, ...(pref as Omit<Prisma.MemberPreferenceUncheckedCreateInput, 'memberId'>) },
          update: pref,
        });
      }
      if (dto.marketingAgreed !== undefined) {
        const cur = await tx.member.findUniqueOrThrow({ where: { id }, select: { marketingAgreed: true } });
        if (cur.marketingAgreed !== dto.marketingAgreed) {
          await tx.member.update({ where: { id }, data: { marketingAgreed: dto.marketingAgreed, marketingAgreedAt: dto.marketingAgreed ? new Date() : null } });
        }
      }
    });
    return this.getSettings(id);
  }

  /** Prisma Unique 위반(P2002) → 409 Conflict */
  private translateUniqueError(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      // MySQL 에서는 인덱스 이름(문자열), 다른 DB 에서는 컬럼 배열로 온다
      const target = JSON.stringify((error.meta as { target?: unknown } | undefined)?.target ?? '');
      return new ConflictException(target.includes('Nickname') || target.includes('nickname') ? '이미 사용 중인 닉네임입니다.' : '이미 가입된 이메일입니다.');
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return new NotFoundException('회원을 찾을 수 없습니다.');
    }
    return error;
  }
}
