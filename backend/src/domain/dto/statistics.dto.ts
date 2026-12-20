import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { STAT_PERIODS, type StatPeriod } from '../../config/statistics.constants.js';
import { DATE_KEY_REGEX } from '../../common/util/kst-time.util.js';

/** GET /statistics/me/* — 기간 (KST 날짜 기준) */
export class StatisticsQuery {
  @ApiPropertyOptional({
    enum: STAT_PERIODS,
    default: '30d',
    description: '7d 7일 / 30d 30일 / 90d 3개월 / year 올해 / all 가입 후 전체 / custom 사용자 지정(from·to 필요, 최대 366일)',
  })
  @IsOptional()
  @IsIn(STAT_PERIODS)
  period?: StatPeriod;

  @ApiPropertyOptional({ example: '2026-11-01', description: 'custom 시작일 (KST)' })
  @IsOptional()
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이에요.' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: 'custom 종료일 (KST, 오늘까지)' })
  @IsOptional()
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이에요.' })
  to?: string;
}
