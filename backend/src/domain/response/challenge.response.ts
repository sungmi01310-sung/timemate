import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TalentCategory } from '@prisma/client';
import { PostAuthorResponse } from './community.response.js';

export const CHALLENGE_PHASES = ['UPCOMING', 'ONGOING', 'ENDED'] as const;
export type ChallengePhase = (typeof CHALLENGE_PHASES)[number];

/** 내 진행률 — 모두 서버가 계산 (프론트에서 계산한 값을 믿지 않음) */
export class ChallengeProgressResponse {
  @ApiProperty({ example: 4, description: '내 인증 횟수' })
  checkInCount: number;

  @ApiProperty({ example: 15 })
  targetCount: number;

  @ApiProperty({ example: 27, description: 'checkInCount / targetCount × 100 (최대 100, 내림)' })
  percent: number;

  @ApiProperty({ example: false, description: '오늘(KST) 인증했는지' })
  checkedInToday: boolean;

  @ApiProperty({ example: true, description: '지금 인증할 수 있는지 (참여 중 + 기간 안 + 오늘 미인증)' })
  canCheckIn: boolean;

  @ApiProperty({ type: [String], example: ['2026-12-18'], description: '내가 인증한 날짜 (KST)' })
  dates: string[];
}

export class ChallengeSummaryResponse {
  @ApiProperty()
  id: number;

  @ApiProperty()
  title: string;

  @ApiProperty({ enum: TalentCategory })
  category: TalentCategory;

  @ApiPropertyOptional({ nullable: true })
  imageUrl: string | null;

  @ApiProperty()
  goal: string;

  @ApiProperty({ example: '2026-12-21' })
  startDate: string;

  @ApiProperty({ example: '2027-01-10' })
  endDate: string;

  @ApiProperty()
  targetCount: number;

  @ApiProperty({ enum: CHALLENGE_PHASES, description: '오늘(KST) 기준 예정·진행 중·종료' })
  phase: ChallengePhase;

  @ApiProperty({ example: 12 })
  participantCount: number;

  @ApiProperty({ example: false, description: '개발용 예시 챌린지' })
  isSample: boolean;

  @ApiProperty({ type: PostAuthorResponse })
  creator: PostAuthorResponse;
}

export class ChallengeDetailResponse extends ChallengeSummaryResponse {
  @ApiProperty()
  description: string;

  @ApiProperty()
  certMethod: string;

  @ApiProperty({ example: '2026-12-19', description: '서버 기준 오늘 (KST)' })
  today: string;

  @ApiProperty({ example: false })
  joined: boolean;

  @ApiProperty({ example: false })
  isCreator: boolean;

  @ApiPropertyOptional({ type: ChallengeProgressResponse, nullable: true, description: '참여 중일 때만' })
  progress: ChallengeProgressResponse | null;
}

export class ChallengePageResponse {
  @ApiProperty({ type: [ChallengeSummaryResponse] })
  items: ChallengeSummaryResponse[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;

  @ApiProperty()
  totalPages: number;
}

export class CheckInResponse {
  @ApiProperty()
  id: number;

  @ApiProperty({ example: '2026-12-19' })
  date: string;

  @ApiProperty()
  content: string;

  @ApiPropertyOptional({ nullable: true })
  imageUrl: string | null;

  @ApiProperty({ type: PostAuthorResponse })
  author: PostAuthorResponse;

  @ApiProperty({ example: '2026-12-19T09:10:00+09:00' })
  createdAt: string;
}

export class CheckInPageResponse {
  @ApiProperty({ type: [CheckInResponse] })
  items: CheckInResponse[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;

  @ApiProperty()
  totalPages: number;
}

export class CheckInResultResponse {
  @ApiProperty({ type: CheckInResponse })
  checkIn: CheckInResponse;

  @ApiProperty({ type: ChallengeProgressResponse })
  progress: ChallengeProgressResponse;
}

export class MyChallengeResponse extends ChallengeSummaryResponse {
  @ApiProperty()
  checkInCount: number;

  @ApiProperty()
  percent: number;
}

export class MyChallengePageResponse {
  @ApiProperty({ type: [MyChallengeResponse] })
  items: MyChallengeResponse[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;

  @ApiProperty()
  totalPages: number;
}
