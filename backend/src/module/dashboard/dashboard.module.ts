import { Module } from '@nestjs/common';
import { DashboardController } from '../../controller/dashboard/dashboard.controller.js';
import { DashboardService } from '../../service/dashboard/dashboard.service.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';

/** 개인 대시보드 — 지갑 조회(WalletQueryService)와 캘린더(CalendarService)를 재사용한다 */
@Module({
  imports: [WalletModule, CalendarModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
