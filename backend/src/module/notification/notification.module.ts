import { Module } from '@nestjs/common';
import { BookingModule } from '../booking/booking.module.js';
import { CommunityModule } from '../community/community.module.js';
import { NotificationController, NotificationPreferenceController } from '../../controller/notification/notification.controller.js';
import { NotificationService } from '../../service/notification/notification.service.js';
import { NotificationEvents } from '../../service/notification/notification.events.js';
import { NotificationTriggers } from '../../service/notification/notification-triggers.service.js';
import { NotificationScheduler } from '../../service/notification/notification.scheduler.js';
import { NotificationGateway } from '../../gateway/notification/notification.gateway.js';

/**
 * 알림 모듈 (STEP 11)
 * - BookingModule: TradeEvents(커밋 후 거래 이벤트) 구독 — 거래·정산 로직은 가져오지 않는다
 * - CommunityModule: CommunityEvents 구독
 * - ChatModule(메시지)·AuthModule(보안 알림)이 NotificationTriggers 를 가져다 쓴다
 * 실시간 전달은 기존 Socket.IO 서버의 user:{memberId} 방 (NotificationGateway)
 */
@Module({
  imports: [BookingModule, CommunityModule],
  controllers: [NotificationController, NotificationPreferenceController],
  providers: [NotificationService, NotificationEvents, NotificationTriggers, NotificationScheduler, NotificationGateway],
  exports: [NotificationTriggers],
})
export class NotificationModule {}
