import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { BookingStatus, ChallengeParticipantStatus, MemberStatus, StudyGroupStatus, StudyMemberStatus, TalentStatus, type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { ProfileImageStorage } from '../member/profile-image.storage.js';
import { MemberRepository } from '../../repository/member/member.repository.js';
import { AuthService } from './auth.service.js';
import { dateKeyToDbDate, todayKst } from '../../common/util/kst-time.util.js';
import type { WithdrawDTO } from '../../domain/dto/auth.dto.js';
import type { WithdrawalBlocker, WithdrawalPreviewResponse } from '../../domain/response/member.response.js';
import type { AuthMember } from '../../type/auth.type.js';

type Tx = Prisma.TransactionClient;

/** 끝나지 않은 거래 — 하나라도 있으면 탈퇴할 수 없다 (승인 정책) */
const OPEN_TRADE: BookingStatus[] = [BookingStatus.PENDING, BookingStatus.ACCEPTED, BookingStatus.CONFIRMED, BookingStatus.IN_PROGRESS, BookingStatus.DISPUTED];
const LIVE_GROUP: StudyGroupStatus[] = [StudyGroupStatus.RECRUITING, StudyGroupStatus.CLOSED, StudyGroupStatus.IN_PROGRESS];

/**
 * 회원 탈퇴 (STEP 10 승인 정책)
 *
 * 막는 경우: 끝나지 않은 거래(대기·수락·확정·진행·분쟁) / 잠긴 코인 / 운영 중인 스터디 모임(모임장)
 * 처리 (한 트랜잭션):
 *  - 남은 사용 가능 코인 소멸 → 원장 WITHDRAWAL_FORFEIT 기록 (WalletService)
 *  - 회원 행은 지우지 않고 status=WITHDRAWN + 개인정보 비식별화 (이메일·이름·닉네임 "탈퇴회원{id}"·사진·소개·관심사·지역)
 *  - 로그인 수단(이메일 비밀번호·소셜 연결) 삭제, 개인 설정·개인 일정·북마크 삭제
 *  - 내 재능 비공개, 모임·챌린지 참여는 나감 처리
 *  - 거래·정산·원장·채팅은 그대로 보존 (상대방 기록 유지, "탈퇴한 회원"으로 표시)
 *  - 게시글은 비활성 작성자 글 숨김 규칙으로 공개 목록에서 빠진다
 * 커밋 후: 모든 Refresh 세션 삭제 + 이 시각 이전 Access Token 무효 + 소켓 끊기, 프로필 이미지 파일 삭제
 */
@Injectable()
export class WithdrawalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly wallet: WalletService,
    private readonly profileImages: ProfileImageStorage,
    private readonly memberRepository: MemberRepository,
    private readonly authService: AuthService,
  ) {}

  async preview(memberId: number): Promise<WithdrawalPreviewResponse> {
    const blockers = await this.blockers(this.prisma, memberId);
    const w = await this.wallet.ensureWallet(memberId);
    const hash = await this.memberRepository.findLocalPasswordById(memberId);
    return { canWithdraw: blockers.length === 0, blockers, forfeitCoins: w.availableBalance, requiresPassword: hash !== null };
  }

  async withdraw(member: AuthMember, dto: WithdrawDTO): Promise<void> {
    const hash = await this.memberRepository.findLocalPasswordById(member.id);
    if (hash) {
      if (!dto.password) throw new BadRequestException('본인 확인을 위해 비밀번호를 입력해 주세요.');
      await this.authService.assertPassword(member.id, dto.password, hash, '비밀번호가 올바르지 않습니다.');
    }

    const profilePath = await this.prisma.$transaction(async (tx) => {
      // 지갑 행을 잠가 확정·정산과 동시에 실행되지 않게 한다
      await this.wallet.ensureWallet(member.id, tx);
      await this.wallet.lockWallets(tx, [member.id]);
      const me = await tx.member.findUniqueOrThrow({ where: { id: member.id }, select: { memberStatus: true, memberProfile: true } });
      if (me.memberStatus !== MemberStatus.ACTIVE) throw new ConflictException('이미 탈퇴했거나 사용할 수 없는 계정입니다.');
      const blockers = await this.blockers(tx, member.id);
      if (blockers.length) throw new ConflictException(blockers[0].message);

      await this.wallet.forfeitForWithdrawal(tx, member.id);
      const id = member.id;
      await tx.member.update({
        where: { id },
        data: {
          memberStatus: MemberStatus.WITHDRAWN,
          memberEmail: `withdrawn-${id}-${randomUUID().slice(0, 8)}@withdrawn.invalid`,
          memberName: '탈퇴회원',
          memberNickname: `탈퇴회원${id}`,
          memberProfile: null,
          memberIntroduction: null,
          offerIntroduction: null,
          region: null,
          meetingPreference: null,
          marketingAgreed: false,
          marketingAgreedAt: null,
        },
      });
      await tx.authAccount.deleteMany({ where: { memberId: id } });
      await tx.memberCategory.deleteMany({ where: { memberId: id } });
      await tx.memberSkill.deleteMany({ where: { memberId: id } });
      await tx.memberPreference.deleteMany({ where: { memberId: id } });
      await tx.personalSchedule.deleteMany({ where: { memberId: id } });
      await tx.talentBookmark.deleteMany({ where: { memberId: id } });
      await tx.bookmark.deleteMany({ where: { memberId: id } });
      await tx.talent.updateMany({ where: { providerId: id, status: TalentStatus.ACTIVE }, data: { status: TalentStatus.INACTIVE } });
      await tx.studyGroupMember.updateMany({
        where: { memberId: id, status: { in: [StudyMemberStatus.PENDING, StudyMemberStatus.APPROVED] }, group: { ownerId: { not: id } } },
        data: { status: StudyMemberStatus.WITHDRAWN },
      });
      await tx.challengeParticipant.updateMany({ where: { memberId: id, status: ChallengeParticipantStatus.ACTIVE }, data: { status: ChallengeParticipantStatus.WITHDRAWN } });
      return me.memberProfile;
    });

    // 커밋 후 — 세션·토큰·소켓 정리 (실패해도 회원 상태가 WITHDRAWN 이라 로그인·API 접근은 이미 막힌다)
    await this.redis.deleteAllRefreshSessions(member.id);
    await this.authService.revokeIssuedTokens(member.id, 'WITHDRAWN');
    await this.profileImages.remove(profilePath);
  }

  private async blockers(db: Tx | PrismaService, memberId: number): Promise<WithdrawalBlocker[]> {
    const [trades, wallet, groups] = await Promise.all([
      db.booking.count({ where: { OR: [{ requesterId: memberId }, { providerId: memberId }], status: { in: OPEN_TRADE } } }),
      db.wallet.findUnique({ where: { memberId }, select: { lockedBalance: true } }),
      db.studyGroup.count({ where: { ownerId: memberId, status: { in: LIVE_GROUP }, endDate: { gte: dateKeyToDbDate(todayKst()) } } }),
    ]);
    const list: WithdrawalBlocker[] = [];
    if (trades) list.push({ code: 'OPEN_TRADES', count: trades, message: `끝나지 않은 거래 ${trades}건이 있어요. 거래를 완료하거나 취소한 뒤 탈퇴할 수 있어요.` });
    if (wallet && wallet.lockedBalance > 0) list.push({ code: 'LOCKED_COINS', count: wallet.lockedBalance, message: `잠긴 코인 ${wallet.lockedBalance} TC 가 있어요. 거래가 정산되거나 반환된 뒤 탈퇴할 수 있어요.` });
    if (groups) list.push({ code: 'OWNED_GROUPS', count: groups, message: `운영 중인 스터디 모임 ${groups}개가 있어요. 모임을 종료한 뒤 탈퇴할 수 있어요.` });
    return list;
  }
}
