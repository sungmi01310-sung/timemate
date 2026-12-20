import { Module } from '@nestjs/common';
import { WalletController } from '../../controller/wallet/wallet.controller.js';
import { WalletService } from '../../service/wallet/wallet.service.js';
import { WalletQueryService } from '../../service/wallet/wallet-query.service.js';

/**
 * 지갑 모듈 — WalletService(잔액 변경, tx 를 받아 호출자 트랜잭션에 참여)를
 * MemberModule(가입 시 초기 지급)·BookingModule(확정·취소·정산)에 제공한다.
 */
@Module({
  controllers: [WalletController],
  providers: [WalletService, WalletQueryService],
  exports: [WalletService, WalletQueryService],
})
export class WalletModule {}
