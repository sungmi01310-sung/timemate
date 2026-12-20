import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CoreModule } from './module/core/core.module.js';
import { MemberModule } from './module/member/member.module.js';
import { AuthModule } from './module/auth/auth.module.js';
import { TalentModule } from './module/talent/talent.module.js';
import { BookingModule } from './module/booking/booking.module.js';
import { WalletModule } from './module/wallet/wallet.module.js';
import { ChatModule } from './module/chat/chat.module.js';
import { CommunityModule } from './module/community/community.module.js';
import { CalendarModule } from './module/calendar/calendar.module.js';
import { DashboardModule } from './module/dashboard/dashboard.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { NotificationModule } from './module/notification/notification.module.js';
import { StatisticsModule } from './module/statistics/statistics.module.js';

@Module({
  imports: [
    CoreModule, // 전역 인프라 (Config · Prisma · Redis · JWT)
    MemberModule,
    AuthModule,
    TalentModule,
    BookingModule,
    WalletModule,
    ChatModule,
    CommunityModule,
    CalendarModule,
    DashboardModule,
    ScheduleModule.forRoot(), // STEP 11 — 예약 리마인더·챌린지 알림·알림 유실 복구
    NotificationModule,
    StatisticsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
