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
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
