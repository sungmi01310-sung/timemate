import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MeetingType, StudyGroupStatus, StudyJoinPolicy, TalentCategory } from '@prisma/client';
import { PostAuthorResponse } from './community.response.js';

export const MY_GROUP_STATUSES = ['NONE', 'OWNER', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as const;
export type MyGroupStatus = (typeof MY_GROUP_STATUSES)[number];

export class GroupSummaryResponse {
  @ApiProperty({ example: 3 })
  id: number;

  @ApiProperty({ example: '포토샵 왕초보 4주 완성 스터디' })
  title: string;

  @ApiProperty({ enum: TalentCategory })
  category: TalentCategory;

  @ApiPropertyOptional({ nullable: true, description: '없으면 카테고리 기본 이미지' })
  imageUrl: string | null;

  @ApiProperty({ example: '매주 과제 하나씩, 함께 피드백해요' })
  summary: string;

  @ApiProperty({ example: 6, description: '정원 (모임장 포함)' })
  maxMembers: number;

  @ApiProperty({ example: 3, description: '참여 확정 인원 (모임장 포함)' })
  memberCount: number;

  @ApiProperty({ enum: MeetingType })
  meetingType: MeetingType;

  @ApiPropertyOptional({ nullable: true })
  location: string | null;

  @ApiProperty({ example: '2027-01-04' })
  startDate: string;

  @ApiProperty({ example: '2027-01-31' })
  endDate: string;

  @ApiProperty({ example: '2027-01-02' })
  recruitUntil: string;

  @ApiProperty({ example: '매주 화·목 20:00' })
  schedule: string;

  @ApiProperty({ enum: StudyJoinPolicy })
  joinPolicy: StudyJoinPolicy;

  @ApiProperty({ enum: StudyGroupStatus, description: '저장된 상태 + 오늘 날짜(KST)로 서버가 계산한 화면용 상태' })
  status: StudyGroupStatus;

  @ApiProperty({ example: true, description: '지금 참여 신청 가능한지 (모집 중 + 마감일 전 + 자리 있음)' })
  recruiting: boolean;

  @ApiProperty({ type: PostAuthorResponse })
  owner: PostAuthorResponse;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;
}

export class GroupMemberResponse extends PostAuthorResponse {
  @ApiProperty({ enum: ['OWNER', 'MEMBER'] })
  role: 'OWNER' | 'MEMBER';
}

export class GroupApplicantResponse extends PostAuthorResponse {
  @ApiPropertyOptional({ example: '열심히 참여하겠습니다!', nullable: true })
  message: string | null;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  appliedAt: string;
}

export class GroupDetailResponse extends GroupSummaryResponse {
  @ApiProperty()
  description: string;

  @ApiProperty()
  goal: string;

  @ApiPropertyOptional({ nullable: true })
  target: string | null;

  @ApiProperty({ type: [GroupMemberResponse], description: '참여 확정 멤버 (닉네임·프로필만)' })
  members: GroupMemberResponse[];

  @ApiProperty({ enum: MY_GROUP_STATUSES, description: '로그인 회원의 참여 상태 (비회원 NONE)' })
  myStatus: MyGroupStatus;

  @ApiProperty({ example: false })
  isOwner: boolean;

  @ApiProperty({ type: [GroupApplicantResponse], description: '승인 대기 신청자 — 모임장에게만 채워짐' })
  applicants: GroupApplicantResponse[];
}

export class GroupPageResponse {
  @ApiProperty({ type: [GroupSummaryResponse] })
  items: GroupSummaryResponse[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;

  @ApiProperty()
  totalPages: number;
}

export class MyGroupResponse extends GroupSummaryResponse {
  @ApiProperty({ enum: MY_GROUP_STATUSES })
  myStatus: MyGroupStatus;
}

export class MyGroupPageResponse {
  @ApiProperty({ type: [MyGroupResponse] })
  items: MyGroupResponse[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;

  @ApiProperty()
  totalPages: number;
}
