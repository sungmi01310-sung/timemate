import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus, LedgerType } from '@prisma/client';

export class WalletResponse {
  @ApiProperty({ example: 3 })
  memberId: number;

  @ApiProperty({ example: '민지메이트' })
  nickname: string;

  @ApiProperty({ example: 8, description: '사용 가능 코인' })
  availableBalance: number;

  @ApiProperty({ example: 2, description: '거래 확정으로 잠긴 코인' })
  lockedBalance: number;

  @ApiProperty({ example: 10, description: '총 보유 = 사용 가능 + 잠금' })
  totalBalance: number;

  @ApiProperty({ example: 5, description: '누적 적립 (재능 제공 정산)' })
  totalEarned: number;

  @ApiProperty({ example: 4, description: '누적 사용 (재능 이용 정산)' })
  totalSpent: number;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  updatedAt: string;
}

export class LedgerCounterpartResponse {
  @ApiProperty({ example: 5 })
  id: number;

  @ApiProperty({ example: '배움메이트' })
  nickname: string;
}

export class LedgerEntryResponse {
  @ApiProperty({ example: 12 })
  id: number;

  @ApiProperty({ enum: LedgerType })
  type: LedgerType;

  @ApiProperty({ example: -2, description: '사용 가능 코인 변화' })
  availableDelta: number;

  @ApiProperty({ example: 2, description: '잠금 코인 변화' })
  lockedDelta: number;

  @ApiProperty({ example: 8 })
  availableBalanceAfter: number;

  @ApiProperty({ example: 2 })
  lockedBalanceAfter: number;

  @ApiProperty({ example: '거래 확정 · 프리미어 영상 편집' })
  description: string;

  @ApiPropertyOptional({ example: 10, nullable: true, description: '관련 거래(예약) ID' })
  bookingId: number | null;

  @ApiPropertyOptional({ example: '프리미어 영상 편집', nullable: true })
  talentTitle: string | null;

  @ApiPropertyOptional({ enum: BookingStatus, nullable: true, description: '관련 거래의 현재 상태' })
  bookingStatus: BookingStatus | null;

  @ApiPropertyOptional({ type: LedgerCounterpartResponse, nullable: true })
  counterpart: LedgerCounterpartResponse | null;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;
}

export class LedgerPageResponse {
  @ApiProperty({ type: [LedgerEntryResponse] })
  items: LedgerEntryResponse[];

  @ApiProperty({ example: 3 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 10 })
  pageSize: number;

  @ApiProperty({ example: 1 })
  totalPages: number;
}

export class WalletSummaryResponse {
  @ApiProperty({ example: '2026-12', description: '기준 월 (KST)' })
  month: string;

  @ApiProperty({ example: 2, description: '이번 달 적립 (정산 기준)' })
  monthEarned: number;

  @ApiProperty({ example: 1, description: '이번 달 사용 (정산 기준)' })
  monthSpent: number;

  @ApiProperty({ example: 180, description: '누적 재능 제공 시간(분) — 완료 거래' })
  providedMinutes: number;

  @ApiProperty({ example: 60, description: '누적 재능 이용 시간(분) — 완료 거래' })
  usedMinutes: number;

  @ApiProperty({ example: 1, description: '진행 중(확정·분쟁) 거래 수' })
  activeTrades: number;
}

export class StatisticsPointResponse {
  @ApiProperty({ example: '2026-12-18' })
  date: string;

  @ApiProperty({ example: 2 })
  earned: number;

  @ApiProperty({ example: 0 })
  spent: number;
}

export class WalletStatisticsResponse {
  @ApiProperty({ example: '7d' })
  range: string;

  @ApiProperty({ example: '2026-12-12' })
  from: string;

  @ApiProperty({ example: '2026-12-18' })
  to: string;

  @ApiProperty({ example: 2 })
  totalEarned: number;

  @ApiProperty({ example: 0 })
  totalSpent: number;

  @ApiProperty({ type: [StatisticsPointResponse] })
  points: StatisticsPointResponse[];
}
