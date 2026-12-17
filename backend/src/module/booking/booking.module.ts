import { Module } from '@nestjs/common';
import { BookingController } from '../../controller/booking/booking.controller.js';
import { BookingRepository } from '../../repository/booking/booking.repository.js';
import { BookingService } from '../../service/booking/booking.service.js';
import { TradeService } from '../../service/booking/trade.service.js';
import { TradeEvents } from '../../service/booking/trade.events.js';
import { TalentModule } from '../talent/talent.module.js';
import { WalletModule } from '../wallet/wallet.module.js';

/**
 * 신청·예약·거래 모듈
 * - TalentModule: 재능 일정 규칙
 * - WalletModule: 거래 확정·정산·반환 시 같은 트랜잭션에서 지갑을 바꾼다
 */
@Module({
  imports: [TalentModule, WalletModule],
  controllers: [BookingController],
  providers: [BookingRepository, BookingService, TradeService, TradeEvents],
  exports: [TradeEvents],
})
export class BookingModule {}
