import { Module } from '@nestjs/common';
import { BookingController } from '../../controller/booking/booking.controller.js';
import { BookingRepository } from '../../repository/booking/booking.repository.js';
import { BookingService } from '../../service/booking/booking.service.js';
import { TradeService } from '../../service/booking/trade.service.js';
import { TradeEvents } from '../../service/booking/trade.events.js';
import { TalentModule } from '../talent/talent.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { PaymentAdminController } from '../../controller/payment/payment-admin.controller.js';
import { PaymentTransaction } from '../../service/payment/payment-transaction.service.js';
import { IdempotencyService } from '../../service/payment/idempotency.service.js';
import { OutboxService } from '../../service/payment/outbox.service.js';
import { PaymentMetrics } from '../../service/payment/payment-metrics.service.js';
import { ReconciliationService } from '../../service/payment/reconciliation.service.js';

/**
 * 신청·예약·거래 모듈
 * - TalentModule: 재능 일정 규칙
 * - WalletModule: 거래 확정·정산·반환 시 같은 트랜잭션에서 지갑을 바꾼다
 * - STEP 15 결제 신뢰성: 트랜잭션 실행기(재시도·멱등성), Transactional Outbox, 결제 지표, 정합성 점검
 */
@Module({
  imports: [TalentModule, WalletModule],
  controllers: [BookingController, PaymentAdminController],
  providers: [
    BookingRepository,
    BookingService,
    TradeService,
    TradeEvents,
    PaymentTransaction,
    IdempotencyService,
    OutboxService,
    PaymentMetrics,
    ReconciliationService,
  ],
  exports: [TradeEvents],
})
export class BookingModule {}
