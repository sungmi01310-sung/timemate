import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus } from '@prisma/client';
import { CalendarEventResponse } from './calendar.response.js';
import { WalletStatisticsResponse } from './wallet.response.js';

export class DashboardProfileResponse {
  @ApiProperty({ example: 3 })
  id: number;

  @ApiProperty({ example: '민지메이트' })
  nickname: string;

  @ApiPropertyOptional({ example: '디자인으로 시간을 나눠요', nullable: true })
  introduction: string | null;

  @ApiPropertyOptional({ example: '/uploads/profiles/a.webp', nullable: true })
  avatarUrl: string | null;
}

export class DashboardCoinResponse {
  @ApiProperty({ example: '2026-12' })
  month: string;

  @ApiProperty({ example: 10, description: '총 보유 = 사용 가능 + 잠금' })
  totalBalance: number;

  @ApiProperty({ example: 8 })
  availableBalance: number;

  @ApiProperty({ example: 2, description: '거래 확정으로 잠긴 코인' })
  lockedBalance: number;

  @ApiProperty({ example: 3, description: '이번 달 적립 (정산 SETTLE_EARN 만)' })
  monthEarned: number;

  @ApiProperty({ example: 1, description: '이번 달 사용 (정산 SETTLE_SPEND 만 — LOCK·반환은 포함하지 않음)' })
  monthSpent: number;
}

export class DashboardActivityResponse {
  @ApiProperty({ example: 180, description: '누적 제공 시간(분) — 완료 거래' })
  providedMinutes: number;

  @ApiProperty({ example: 120, description: '누적 이용 시간(분) — 완료 거래' })
  usedMinutes: number;

  @ApiProperty({ example: 4, description: '완료한 거래 수 (제공 + 이용)' })
  completedTrades: number;

  @ApiProperty({ example: 2, description: '공개 중인 내 재능 수' })
  talentCount: number;

  @ApiProperty({ example: 1, description: '참여 중인 스터디 모임 수 (모집·진행 중)' })
  studyCount: number;

  @ApiProperty({ example: 1, description: '참여 중인 챌린지 수 (끝나지 않은 것)' })
  challengeCount: number;
}

export class DashboardTradeResponse {
  @ApiProperty({ example: 12 })
  bookingId: number;

  @ApiProperty({ example: '프리미어 영상 편집 기초' })
  talentTitle: string;

  @ApiProperty({ enum: BookingStatus })
  status: BookingStatus;

  @ApiProperty({ enum: ['PROVIDER', 'REQUESTER'] })
  role: 'PROVIDER' | 'REQUESTER';

  @ApiProperty({ example: '배움메이트' })
  counterpartNickname: string;

  @ApiProperty({ example: '2026-12-24T19:00:00+09:00' })
  startAt: string;

  @ApiProperty({ example: '2026-12-24T21:00:00+09:00' })
  endAt: string;

  @ApiProperty({ example: 2 })
  requiredTimeCoin: number;

  @ApiPropertyOptional({ example: 7, nullable: true, description: '거래 채팅방 (수락 이후 생성)' })
  chatRoomId: number | null;
}

export class DashboardRecentResponse {
  @ApiProperty({ example: 'TRADE-31', description: '화면용 키' })
  id: string;

  @ApiProperty({ enum: ['TRADE', 'COIN', 'POST', 'COMMENT', 'CHECK_IN'] })
  type: 'TRADE' | 'COIN' | 'POST' | 'COMMENT' | 'CHECK_IN';

  @ApiProperty({ example: '거래가 확정되었어요' })
  title: string;

  @ApiPropertyOptional({ example: '프리미어 영상 편집 기초', nullable: true })
  description: string | null;

  @ApiPropertyOptional({ example: 2, nullable: true, description: 'COIN — 사용 가능 코인 변화' })
  amount: number | null;

  @ApiPropertyOptional({ example: '/my/trades/12', nullable: true })
  url: string | null;

  @ApiProperty({ example: '2026-12-20T10:00:00+09:00' })
  at: string;
}

export class DashboardResponse {
  @ApiProperty({ type: DashboardProfileResponse })
  profile: DashboardProfileResponse;

  @ApiProperty({ type: DashboardCoinResponse })
  coin: DashboardCoinResponse;

  @ApiProperty({ type: DashboardActivityResponse })
  activity: DashboardActivityResponse;

  @ApiProperty({ type: [CalendarEventResponse], description: '오늘부터 14일 안의 일정 (최대 6개)' })
  upcoming: CalendarEventResponse[];

  @ApiProperty({ type: [DashboardTradeResponse], description: '진행 중인 거래 (신청·수락·확정·분쟁, 최대 5개)' })
  activeTrades: DashboardTradeResponse[];

  @ApiProperty({ example: 3, description: '진행 중인 거래 전체 수' })
  activeTradeCount: number;

  @ApiProperty({ type: [DashboardRecentResponse], description: '최근 활동 (최대 8개)' })
  recent: DashboardRecentResponse[];
}

export class ActivitySummaryResponse {
  @ApiProperty({ example: '7d' })
  period: string;

  @ApiProperty({ example: '2026-12-14' })
  from: string;

  @ApiProperty({ example: '2026-12-20' })
  to: string;

  @ApiProperty({ type: WalletStatisticsResponse, description: '날짜별 적립·사용 (정산 기준, 1 TC = 1시간)' })
  coin: WalletStatisticsResponse;

  @ApiProperty({ example: 120, description: '기간 내 완료된 거래의 제공 시간(분)' })
  providedMinutes: number;

  @ApiProperty({ example: 60 })
  usedMinutes: number;

  @ApiProperty({ example: 3, description: '기간 내 완료 거래 수' })
  completedTrades: number;

  @ApiProperty({ example: 5, description: '기간 내 챌린지 인증 수' })
  checkIns: number;

  @ApiProperty({ example: 2, description: '기간 내 작성한 게시글 수' })
  posts: number;

  @ApiProperty({ example: 4, description: '기간 내 작성한 댓글 수' })
  comments: number;
}
