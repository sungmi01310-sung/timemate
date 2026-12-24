import { Injectable } from '@nestjs/common';
import {
  AuthProvider,
  MemberCategoryKind,
  type MeetingType,
  type Prisma,
  type TalentCategory,
} from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';

/** 회원 조회 시 함께 가져올 관계 (비밀번호가 담긴 socials 는 필요한 곳에서만 별도 조회) */
export const MEMBER_PROFILE_INCLUDE = {
  categories: { select: { category: true, kind: true } },
  skills: { select: { name: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.MemberInclude;

export type MemberWithProfile = Prisma.MemberGetPayload<{
  include: typeof MEMBER_PROFILE_INCLUDE;
}>;

export interface CreateLocalMemberInput {
  memberEmail: string;
  memberName: string;
  memberNickname: string;
  memberIntroduction?: string;
  hashedPassword: string;
  termsVersion: string;
  marketingAgreed: boolean;
}

/** 소셜 가입 입력 (STEP 13) — 비밀번호 없음, 이메일은 공급자가 인증한 경우에만 */
export interface CreateSocialMemberInput {
  provider: AuthProvider;
  providerId: string;
  memberEmail: string | null;
  memberName: string;
  memberNickname: string;
  termsVersion: string;
  marketingAgreed: boolean;
}

/**
 * Repository: DB 접근(Prisma 쿼리)만 담당한다. (학원 MemberRepository 패턴)
 * 비즈니스 규칙(중복 검사 메시지, 권한 등)은 Service 에서 처리한다.
 */
@Injectable()
export class MemberRepository {
  constructor(private readonly prisma: PrismaService) {}

  async existsByEmail(memberEmail: string) {
    const count = await this.prisma.member.count({ where: { memberEmail } });
    return count > 0;
  }

  async existsByNickname(memberNickname: string, excludeId?: number) {
    const count = await this.prisma.member.count({
      where: {
        memberNickname,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
    return count > 0;
  }

  /** 회원 + LOCAL 로그인 계정을 한 트랜잭션으로 생성 (nested create) */
  /** db: 트랜잭션 안에서 호출할 때 tx 를 넘긴다 (가입 + 지갑 + 초기 지급을 한 번에 커밋) */
  async createLocalMember(
    input: CreateLocalMemberInput,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const now = new Date();
    return db.member.create({
      data: {
        memberEmail: input.memberEmail,
        memberName: input.memberName,
        memberNickname: input.memberNickname,
        memberIntroduction: input.memberIntroduction || null,
        termsVersion: input.termsVersion,
        termsAgreedAt: now,
        privacyAgreedAt: now,
        marketingAgreed: input.marketingAgreed,
        marketingAgreedAt: input.marketingAgreed ? now : null,
        socials: {
          create: {
            memberProvider: AuthProvider.LOCAL,
            memberPassword: input.hashedPassword,
          },
        },
      },
      include: MEMBER_PROFILE_INCLUDE,
    });
  }

  /** 소셜 회원 + 소셜 로그인 계정 생성 (STEP 13) — (provider, providerId) UNIQUE 가 중복 가입을 막는다 */
  async createSocialMember(
    input: CreateSocialMemberInput,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const now = new Date();
    return db.member.create({
      data: {
        memberEmail: input.memberEmail,
        memberName: input.memberName,
        memberNickname: input.memberNickname,
        termsVersion: input.termsVersion,
        termsAgreedAt: now,
        privacyAgreedAt: now,
        marketingAgreed: input.marketingAgreed,
        marketingAgreedAt: input.marketingAgreed ? now : null,
        // STEP 16 — 소셜 공급자가 "검증됨"이라고 알려준 이메일만 저장되므로(STEP 13), 이메일이 있으면 인증된 것으로 본다
        emailVerifiedAt: input.memberEmail ? now : null,
        socials: {
          create: {
            memberProvider: input.provider,
            memberProviderId: input.providerId,
          },
        },
      },
      include: MEMBER_PROFILE_INCLUDE,
    });
  }

  /** 소셜 계정으로 회원 찾기 (STEP 13) */
  findBySocial(provider: AuthProvider, providerId: string) {
    return this.prisma.authAccount.findUnique({
      where: {
        memberProvider_memberProviderId: {
          memberProvider: provider,
          memberProviderId: providerId,
        },
      },
      select: {
        memberId: true,
        member: {
          select: {
            id: true,
            memberEmail: true,
            memberRole: true,
            memberStatus: true,
          },
        },
      },
    });
  }

  /** 회원의 로그인 수단 목록 — 비밀번호 해시는 꺼내지 않는다 (STEP 13) */
  listAuthAccounts(memberId: number) {
    return this.prisma.authAccount.findMany({
      where: { memberId },
      select: { memberProvider: true, linkedAt: true },
      orderBy: { linkedAt: 'asc' },
    });
  }

  /** 로그인 검증용: 이메일 + LOCAL 계정(비밀번호 해시 포함) — 외부로 반환하지 말 것 */
  async findLocalAccountByEmail(memberEmail: string) {
    return this.prisma.member.findUnique({
      where: { memberEmail },
      select: {
        id: true,
        memberEmail: true,
        memberRole: true,
        memberStatus: true,
        socials: {
          where: { memberProvider: AuthProvider.LOCAL },
          select: { memberPassword: true },
        },
      },
    });
  }

  /** STEP 16 — 이메일 인증 상태 */
  findEmailVerification(id: number) {
    return this.prisma.member.findUnique({
      where: { id },
      select: { memberEmail: true, emailVerifiedAt: true, memberNickname: true, memberStatus: true },
    });
  }

  /** STEP 16 — 인증 완료 기록 (이미 인증됐으면 그대로) */
  markEmailVerified(id: number) {
    return this.prisma.member.updateMany({ where: { id, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
  }

  async findIdAndStatusByEmail(memberEmail: string) {
    return this.prisma.member.findUnique({
      where: { memberEmail },
      select: { id: true, memberStatus: true },
    });
  }

  /** 이메일 가입(LOCAL) 비밀번호 해시 — 소셜 전용 회원이면 null */
  async findLocalPasswordById(memberId: number) {
    const a = await this.prisma.authAccount.findUnique({
      where: {
        memberId_memberProvider: {
          memberId,
          memberProvider: AuthProvider.LOCAL,
        },
      },
      select: { memberPassword: true },
    });
    return a?.memberPassword ?? null;
  }

  async findStatusById(id: number) {
    return this.prisma.member.findUnique({
      where: { id },
      select: {
        id: true,
        memberEmail: true,
        memberRole: true,
        memberStatus: true,
      },
    });
  }

  async findProfileById(id: number) {
    return this.prisma.member.findUnique({
      where: { id },
      include: MEMBER_PROFILE_INCLUDE,
    });
  }

  async updateProfile(id: number, data: Prisma.MemberUpdateInput) {
    return this.prisma.member.update({
      where: { id },
      data,
      include: MEMBER_PROFILE_INCLUDE,
    });
  }

  async updateLocalPassword(memberId: number, hashedPassword: string) {
    return this.prisma.authAccount.update({
      where: {
        memberId_memberProvider: {
          memberId,
          memberProvider: AuthProvider.LOCAL,
        },
      },
      data: { memberPassword: hashedPassword },
    });
  }

  /** 프로필 전체 교체 (STEP 10) — 카테고리 3종·키워드를 지우고 다시 저장, 중간 실패 시 전부 롤백 */
  async replaceProfile(
    memberId: number,
    data: {
      memberNickname: string;
      memberIntroduction?: string;
      offerIntroduction?: string;
      interests: TalentCategory[];
      offerCategories: TalentCategory[];
      learnCategories: TalentCategory[];
      skills: string[];
      region?: string;
      meetingPreference?: MeetingType | null;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.memberCategory.deleteMany({ where: { memberId } });
      const rows = [
        ...data.interests.map((category) => ({
          memberId,
          category,
          kind: MemberCategoryKind.INTEREST,
        })),
        ...data.offerCategories.map((category) => ({
          memberId,
          category,
          kind: MemberCategoryKind.OFFER,
        })),
        ...data.learnCategories.map((category) => ({
          memberId,
          category,
          kind: MemberCategoryKind.LEARN,
        })),
      ];
      if (rows.length) await tx.memberCategory.createMany({ data: rows });
      await tx.memberSkill.deleteMany({ where: { memberId } });
      if (data.skills.length)
        await tx.memberSkill.createMany({
          data: data.skills.map((name) => ({ memberId, name })),
        });
      return tx.member.update({
        where: { id: memberId },
        data: {
          memberNickname: data.memberNickname,
          memberIntroduction: data.memberIntroduction || null,
          offerIntroduction: data.offerIntroduction || null,
          region: data.region || null,
          meetingPreference: data.meetingPreference ?? null,
        },
        include: MEMBER_PROFILE_INCLUDE,
      });
    });
  }

  /**
   * 온보딩 저장 — 기존 선택을 지우고 새로 저장 (전체 교체)
   * $transaction: 중간에 실패하면 전부 롤백되어 "반쯤 저장된" 상태가 남지 않는다.
   */
  async replaceOnboarding(
    memberId: number,
    data: {
      interests?: TalentCategory[];
      offerCategories?: TalentCategory[];
      skills?: string[];
      offerIntroduction?: string;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (data.interests) {
        await tx.memberCategory.deleteMany({
          where: { memberId, kind: MemberCategoryKind.INTEREST },
        });
        await tx.memberCategory.createMany({
          data: data.interests.map((category) => ({
            memberId,
            category,
            kind: MemberCategoryKind.INTEREST,
          })),
        });
      }
      if (data.offerCategories) {
        await tx.memberCategory.deleteMany({
          where: { memberId, kind: MemberCategoryKind.OFFER },
        });
        await tx.memberCategory.createMany({
          data: data.offerCategories.map((category) => ({
            memberId,
            category,
            kind: MemberCategoryKind.OFFER,
          })),
        });
      }
      if (data.skills) {
        await tx.memberSkill.deleteMany({ where: { memberId } });
        await tx.memberSkill.createMany({
          data: data.skills.map((name) => ({ memberId, name })),
        });
      }
      return tx.member.update({
        where: { id: memberId },
        data: {
          onboardingCompleted: true,
          ...(data.offerIntroduction !== undefined
            ? { offerIntroduction: data.offerIntroduction || null }
            : {}),
        },
        include: MEMBER_PROFILE_INCLUDE,
      });
    });
  }
}
