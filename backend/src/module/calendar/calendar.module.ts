import { Module } from '@nestjs/common';
import { CalendarController } from '../../controller/calendar/calendar.controller.js';
import { CalendarService } from '../../service/calendar/calendar.service.js';

/** 통합 캘린더 — DashboardModule 이 "다가오는 일정"에 CalendarService 를 재사용한다 */
@Module({
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
