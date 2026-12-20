import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { STATISTICS_RANGES, type StatisticsRange } from '../../config/coin.constants.js';

/** GET /members/me/activity-summary */
export class ActivitySummaryQuery {
  @ApiPropertyOptional({ enum: Object.keys(STATISTICS_RANGES), default: '7d', description: '7d 7일 / 30d 30일 / 90d 3개월' })
  @IsOptional()
  @IsIn(Object.keys(STATISTICS_RANGES))
  period?: StatisticsRange;
}
