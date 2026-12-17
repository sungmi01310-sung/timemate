import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemberRole, MemberStatus, TalentCategory } from '@prisma/client';

/**
 * 회원 응답 — 비밀번호(AuthAccount.memberPassword)와 토큰 정보는 절대 포함하지 않는다.
 * Prisma 엔티티를 그대로 반환하지 않고 이 형태로 "변환"해서 반환한다.
 */
export class MemberResponse {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 'mate@timemate.kr' })
  memberEmail: string;

  @ApiProperty({ example: '김민지' })
  memberName: string;

  @ApiProperty({ example: '민지메이트' })
  memberNickname: string;

  @ApiPropertyOptional({ example: null, nullable: true, description: '프로필 이미지 URL (업로드 기능은 추후 구현, 없으면 기본 아바타)' })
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

  @ApiPropertyOptional({ example: 'UI 디자인 기초를 알려드릴 수 있어요.', nullable: true })
  offerIntroduction: string | null;

  @ApiProperty({ example: '2026-12-17T09:00:00.000Z' })
  memberCreatedAt: Date;
}

export class AvailabilityResponse {
  @ApiProperty({ example: true, description: '사용 가능 여부' })
  available: boolean;
}

export class ResetTokenStatusResponse {
  @ApiProperty({ example: true })
  valid: boolean;
}
