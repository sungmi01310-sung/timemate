import { Module } from '@nestjs/common';
import { StatisticsController } from '../../controller/statistics/statistics.controller.js';
import { StatisticsService } from '../../service/statistics/statistics.service.js';

/** 개인·공개 통계 (STEP 11) — 읽기 전용 집계. 거래·지갑 로직은 가져오지 않고 MySQL 기록만 읽는다 */
@Module({
  controllers: [StatisticsController],
  providers: [StatisticsService],
})
export class StatisticsModule {}
