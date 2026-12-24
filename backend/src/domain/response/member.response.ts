import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MeetingType, MemberRole, MemberStatus, ProfileVisibility, TalentCategory } from '@prisma/client';
import type { NotificationPrefs } from '../../config/notification.constants.js';

/**
 * 회원 응답 — 비밀번호(AuthAccount.memberPassword)와 토큰 정보는 절대 포함하지 않는다.
 * Prisma 엔티티를 그대로 반환하지 않고 이 형태로 "변환"해서 반환한다.
 */
export class MemberResponse {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiPropertyOptional({ example: 'mate@timemate.kr', nullable: true, description: '이메일을 제공하지 않은 소셜 가입자는 null' })
  memberEmail: string | null;

  @ApiProperty({ example: '김민지' })
  memberName: string;

  @ApiProperty({ example: '민지메이트' })
  memberNickname: string;

  @ApiPropertyOptional({ example: null, nullable: true, description: '프로필 이미지 경로 (/uploads/profiles/…, 없으면 기본 아바타)' })
  memberProfile: string | null;

  @ApiPropertyOptional({ example: '사진 찍는 걸 좋아하는 개발자예요.', nullable: true })
  memberIntroduction: string | null;

  @ApiProperty({ enum: MemberRole, example: MemberRole.USER })
  memberRole: MemberRole;

  @ApiProperty({ enum: MemberStatus, example: MemberStatus.ACTIVE })
  memberStatus: MemberStatus;

  @ApiProperty({ example: false })
  marketingAgreed: boolean;

  @ApiProperty({ example: false })
  onboardingCompleted: boolean;

  @ApiProperty({ enum: TalentCategory, isArray: true, example: ['dev', 'music'] })
  interests: TalentCategory[];

  @ApiProperty({ enum: TalentCategory, isArray: true, example: ['design'] })
  offerCategories: TalentCategory[];

  @ApiProperty({ type: [String], example: ['피그마'] })
  skills: string[];

  @ApiPropertyOptional({ example: 'UI 디자인 기초를 알려드릴 수 있어요.', nullable: true, description: '자기소개' })
  offerIntroduction: string | null;

  @ApiProperty({ enum: TalentCategory, isArray: true, example: ['music'], description: '배우고 싶은 재능' })
  learnCategories: TalentCategory[];

  @ApiPropertyOptional({ example: '서울 마포구', nullable: true })
  region: string | null;

  @ApiPropertyOptional({ enum: MeetingType, nullable: true, description: '선호 진행 방식' })
  meetingPreference: MeetingType | null;

  @ApiProperty({ example: '2026-12-17T09:00:00.000Z' })
  memberCreatedAt: Date;

  @ApiProperty({ example: false, description: 'STEP 16 — 이메일 인증 여부 (소셜 가입은 공급자가 검증한 이메일이면 true)' })
  emailVerified: boolean;
}

export class AvailabilityResponse {
  @ApiProperty({ example: true, description: '사용 가능 여부' })
  available: boolean;
}

export class ResetTokenStatusResponse {
  @ApiProperty({ example: true })
  valid: boolean;
}

/** 탈퇴를 막는 사유 */
export class WithdrawalBlocker {
  @ApiProperty({ enum: ['OPEN_TRADES', 'LOCKED_COINS', 'OWNED_GROUPS'] })
  code: 'OPEN_TRADES' | 'LOCKED_COINS' | 'OWNED_GROUPS';

  @ApiProperty({ example: 1 })
  count: number;

  @ApiProperty({ example: '끝나지 않은 거래 1건이 있어요. 거래를 완료하거나 취소한 뒤 탈퇴할 수 있어요.' })
  message: string;
}

/** GET /auth/withdrawal — 탈퇴 전 확인 */
export class WithdrawalPreviewResponse {
  @ApiProperty({ example: false })
  canWithdraw: boolean;

  @ApiProperty({ type: [WithdrawalBlocker] })
  blockers: WithdrawalBlocker[];

  @ApiProperty({ example: 3, description: '탈퇴하면 소멸되는 사용 가능 코인' })
  forfeitCoins: number;

  @ApiProperty({ example: true, description: '이메일 가입 회원 — 탈퇴 시 비밀번호 확인 필요' })
  requiresPassword: boolean;
}

/** GET /members/me/settings */
export class MemberSettingsResponse {
  @ApiPropertyOptional({ example: 'mate@timemate.kr', nullable: true, description: '이메일을 제공하지 않은 소셜 가입자는 null' })
  memberEmail: string | null;

  @ApiProperty({ example: '김민지' })
  memberName: string;

  @ApiProperty({ example: true, description: '이메일 비밀번호 로그인 가능 (false 면 소셜 전용)' })
  hasPassword: boolean;

  @ApiProperty({ enum: ProfileVisibility })
  profileVisibility: ProfileVisibility;

  @ApiProperty({
    example: { booking: true, coin: true, chat: true, community: true, challenge: true, reminder: true },
    description: '알림 수신 설정 (STEP 11). 계정 보안 알림은 끌 수 없어 항목이 없음',
  })
  notificationPreferences: NotificationPrefs;

  @ApiProperty({ example: false })
  marketingAgreed: boolean;

  @ApiProperty({ example: 2, description: '로그인 중인 기기 수 (유효한 Refresh 세션)' })
  activeSessions: number;

  @ApiProperty({ example: '2026-12-17T09:00:00+09:00' })
  joinedAt: string;
}
