import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MemberCategoryKind, Prisma } from '@prisma/client';
import { MemberRepository, type CreateLocalMemberInput, type MemberWithProfile } from '../../repository/member/member.repository.js';
import type { OnboardingDTO, UpdateMemberDTO } from '../../domain/dto/member.dto.js';
import type { MemberResponse } from '../../domain/response/member.response.js';
import { PrismaService } from '../prisma/prisma.service.js';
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
      memberCreatedAt: member.memberCreatedAt,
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
