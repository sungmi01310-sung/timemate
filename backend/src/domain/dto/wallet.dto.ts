import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { LEDGER_FILTER, STATISTICS_RANGES, type LedgerFilter, type StatisticsRange } from '../../config/coin.constants.js';
import { DATE_KEY_REGEX } from '../../common/util/kst-time.util.js';

/** GET /wallet/me/history */
export class WalletHistoryQuery {
  @ApiPropertyOptional({ enum: Object.keys(LEDGER_FILTER), description: 'earn 적립 / spend 사용 / lock 잠금 / refund 반환 / grant 초기 지급' })
  @IsOptional()
  @IsIn(Object.keys(LEDGER_FILTER))
  type?: LedgerFilter;

  @ApiPropertyOptional({ example: '2026-12-01', description: '시작일 (KST, 포함)' })
  @IsOptional()
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: '종료일 (KST, 포함)' })
  @IsOptional()
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  to?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 10, default: 10, description: '최대 50' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;
}

/** GET /wallet/me/statistics */
export class WalletStatisticsQuery {
  @ApiPropertyOptional({ enum: Object.keys(STATISTICS_RANGES), default: '7d' })
  @IsOptional()
  @IsIn(Object.keys(STATISTICS_RANGES))
  range?: StatisticsRange;
}
