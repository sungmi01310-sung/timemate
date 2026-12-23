import { Module } from '@nestjs/common';
import { BookingModule } from '../booking/booking.module.js';
import { MemberModule } from '../member/member.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { ChatController } from '../../controller/chat/chat.controller.js';
import { RealtimeStatusController } from '../../controller/chat/realtime-status.controller.js';
import { ChatGateway } from '../../gateway/chat/chat.gateway.js';
import { ChatRepository } from '../../repository/chat/chat.repository.js';
import { ChatService } from '../../service/chat/chat.service.js';
import { PresenceService } from '../../service/chat/presence.service.js';
import { SocketMetrics } from '../../service/chat/socket-metrics.service.js';
import { SocketAuthService } from '../../service/chat/socket-auth.service.js';

/**
 * 채팅 모듈 (학원 ChatModule: providers [ChatGateway, ChatService] 에 계층을 나눠 확장)
 * - BookingModule: TradeEvents(커밋 후 거래 이벤트) 구독
 * - MemberModule: 소켓 인증 시 회원 상태 확인
 * - NotificationModule: 메시지 저장 후 채팅 알림 (STEP 11)
 */
@Module({
  imports: [BookingModule, MemberModule, NotificationModule],
  controllers: [ChatController, RealtimeStatusController],
  providers: [
    ChatGateway,
    ChatService,
    ChatRepository,
    PresenceService,
    SocketMetrics,
    SocketAuthService,
  ],
  exports: [SocketMetrics, PresenceService],
})
export class ChatModule {}
