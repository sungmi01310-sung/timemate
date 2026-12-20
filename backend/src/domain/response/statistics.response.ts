import { ApiProperty } from '@nestjs/swagger';
import { STAT_PERIODS, type StatBucket, type StatPeriod } from '../../config/statistics.constants.js';

/** 모든 통계 응답의 기간 정보 */
export class StatRangeResponse {
  @ApiProperty({ enum: STAT_PERIODS })
  period: StatPeriod;

  @ApiProperty({ example: '2026-11-21', description: 'KST 시작일 (포함)' })
  from: string;

  @ApiProperty({ example: '2026-12-20', description: 'KST 종료일 (포함)' })
  to: string;

  @ApiProperty({ enum: ['day', 'week', 'month'], description: '그래프 묶음 단위' })
  bucket: StatBucket;
}

export class StatBucketPoint {
  @ApiProperty({ example: '2026-12-14', description: '묶음 키 (일: 날짜, 주: 월요일 날짜, 월: YYYY-MM)' })
  key: string;

  @ApiProperty({ example: '2026-12-14' })
  start: string;

  @ApiProperty({ example: '2026-12-20' })
  end: string;
}

export class BadgeResponse {
  @ApiProperty({ example: 'FIRST_EXCHANGE' })
  code: string;

  @ApiProperty({ example: '첫 교환' })
  label: string;

  @ApiProperty({ example: '재능 교환을 처음으로 완료했어요' })
  description: string;

  @ApiProperty({ example: true })
  earned: boolean;

  @ApiProperty({ example: 1, description: '지금까지의 실제 기록 (가입 후 전체)' })
  current: number;

  @ApiProperty({ example: 1 })
  target: number;

  @ApiProperty({ example: '회' })
  unit: string;
}

export class StatSummaryResponse extends StatRangeResponse {
  @ApiProperty({ example: 120, description: '제공한 시간 (정산 완료 거래, 분)' })
  providedMinutes: number;

  @ApiProperty({ example: 60, description: '배운 시간 (정산 완료 거래, 분)' })
  usedMinutes: number;

  @ApiProperty({ example: 3, description: '완료한 거래 수 (제공 + 신청)' })
  completedTrades: number;

  @ApiProperty({ example: 4, description: '적립 코인 (정산 적립만 — 잠금·반환·초기 지급 제외)' })
  earnedCoins: number;

  @ApiProperty({ example: 2, description: '사용 코인 (정산 사용만)' })
  spentCoins: number;

  @ApiProperty({ example: 5, description: '챌린지 인증 수' })
  checkIns: number;

  @ApiProperty({ example: 2 })
  posts: number;

  @ApiProperty({ example: 6 })
  comments: number;

  @ApiProperty({ example: 9, description: '기간 안에 성장 활동(거래 완료·인증·글·댓글)이 있었던 날 수 — 로그인은 세지 않음' })
  activeDays: number;

  @ApiProperty({ example: 3, description: '오늘(또는 어제)까지 이어진 연속 활동 일수' })
  currentStreak: number;

  @ApiProperty({ example: 7, description: '가입 후 가장 긴 연속 활동 일수' })
  longestStreak: number;

  @ApiProperty({ type: [BadgeResponse] })
  badges: BadgeResponse[];
}

export class TradePoint extends StatBucketPoint {
  @ApiProperty({ example: 60 })
  providedMinutes: number;

  @ApiProperty({ example: 0 })
  usedMinutes: number;

  @ApiProperty({ example: 1 })
  providedCount: number;

  @ApiProperty({ example: 0 })
  usedCount: number;
}

export class StatTradesResponse extends StatRangeResponse {
  @ApiProperty({ example: 120 })
  providedMinutes: number;

  @ApiProperty({ example: 60 })
  usedMinutes: number;

  @ApiProperty({ example: 3 })
  completedTrades: number;

  @ApiProperty({ type: [TradePoint] })
  points: TradePoint[];
}

export class WalletPoint extends StatBucketPoint {
  @ApiProperty({ example: 2 })
  earned: number;

  @ApiProperty({ example: 1 })
  spent: number;
}

export class StatWalletResponse extends StatRangeResponse {
  @ApiProperty({ example: 4 })
  earned: number;

  @ApiProperty({ example: 2 })
  spent: number;

  @ApiProperty({ example: 2, description: '적립 − 사용' })
  net: number;

  @ApiProperty({ example: 5, description: '현재 사용 가능 잔액 (지갑)' })
  availableBalance: number;

  @ApiProperty({ example: 1, description: '현재 잠긴 코인 (확정된 거래)' })
  lockedBalance: number;

  @ApiProperty({ type: [WalletPoint] })
  points: WalletPoint[];
}

export class CategoryStat {
  @ApiProperty({ example: 'design', description: 'TalentCategory' })
  category: string;

  @ApiProperty({ example: 120 })
  providedMinutes: number;

  @ApiProperty({ example: 60 })
  usedMinutes: number;

  @ApiProperty({ example: 3 })
  trades: number;
}

export class StatCategoriesResponse extends StatRangeResponse {
  @ApiProperty({ example: 180 })
  totalMinutes: number;

  @ApiProperty({ type: [CategoryStat], description: '기록이 있는 분야만, 많은 순' })
  items: CategoryStat[];
}

export class CommunityPoint extends StatBucketPoint {
  @ApiProperty({ example: 1 })
  posts: number;

  @ApiProperty({ example: 2 })
  comments: number;

  @ApiProperty({ example: 1 })
  checkIns: number;
}

export class StatCommunityResponse extends StatRangeResponse {
  @ApiProperty({ example: 2 })
  posts: number;

  @ApiProperty({ example: 6 })
  comments: number;

  @ApiProperty({ example: 4, description: '내 글이 받은 좋아요 (내가 누른 것 제외)' })
  likesReceived: number;

  @ApiProperty({ example: 1, description: '참여한 스터디·모임 (승인된 참여)' })
  groupsJoined: number;

  @ApiProperty({ example: 1, description: '만든 모임' })
  groupsCreated: number;

  @ApiProperty({ example: 2 })
  challengesJoined: number;

  @ApiProperty({ example: 5 })
  checkIns: number;

  @ApiProperty({ example: 1, description: '목표 인증 횟수를 채운 챌린지 (채운 날 기준)' })
  challengeGoals: number;

  @ApiProperty({ type: [CommunityPoint] })
  points: CommunityPoint[];
}

export class HeatmapDay {
  @ApiProperty({ example: '2026-12-20' })
  date: string;

  @ApiProperty({ example: 3, description: '그날의 성장 활동 수 (거래 완료 + 인증 + 글 + 댓글)' })
  count: number;

  @ApiProperty({ example: 2, description: '0~4 단계' })
  level: number;
}

export class StatActivityResponse {
  @ApiProperty({ example: '2025-12-14', description: '히트맵 시작일 (일요일)' })
  from: string;

  @ApiProperty({ example: '2026-12-20' })
  to: string;

  @ApiProperty({ example: [1, 2, 4, 7], description: '단계 경계 (count ≥ 값이면 1·2·3·4단계)' })
  thresholds: number[];

  @ApiProperty({ example: 42 })
  activeDays: number;

  @ApiProperty({ example: 120 })
  totalActivities: number;

  @ApiProperty({ example: 3 })
  currentStreak: number;

  @ApiProperty({ example: 7 })
  longestStreak: number;

  @ApiProperty({ type: [HeatmapDay] })
  days: HeatmapDay[];
}

export class PublicSummaryResponse {
  @ApiProperty({ example: 128, description: '활동 중인 회원 수' })
  members: number;

  @ApiProperty({ example: 5400, description: '완료된 교환 시간 합계 (분)' })
  exchangedMinutes: number;

  @ApiProperty({ example: 87, description: '완료된 재능 교환 수' })
  completedTrades: number;

  @ApiProperty({ example: 56, description: '지금 공개 중인 재능 수' })
  activeTalents: number;

  @ApiProperty({ example: '2026-12-20T22:00:00+09:00', description: '집계 시각 (최대 10분 캐시)' })
  updatedAt: string;
}
