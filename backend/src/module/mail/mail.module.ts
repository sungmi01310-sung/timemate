import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BookingModule } from '../booking/booking.module.js';
import { MailService } from '../../service/mail/mail.service.js';
import { MailQueue } from '../../service/mail/mail-queue.service.js';
import { TradeMailListener } from '../../service/mail/trade-mail.listener.js';
import {
  LogMailDriver,
  MAIL_DRIVER,
  SesMailDriver,
  type MailDriver,
} from '../../service/mail/mail.driver.js';

/**
 * 메일 드라이버 선택 — MAIL_DRIVER=ses 이면 AWS SES, 아니면 개발 메일함(실제 발송 X)
 * 운영 환경에서 SES 설정이 없으면 서버를 띄우지 않는다 (메일이 조용히 사라지는 것을 막기 위해)
 */
function createMailDriver(config: ConfigService): MailDriver {
  const logger = new Logger('MailDriver');
  if (config.get<string>('MAIL_DRIVER') === 'ses') {
    const region =
      config.get<string>('AWS_SES_REGION') || config.get<string>('AWS_REGION');
    const from = config.get<string>('AWS_SES_FROM_EMAIL');
    if (!region || !from)
      throw new Error(
        'MAIL_DRIVER=ses 에는 AWS_SES_REGION(또는 AWS_REGION) · AWS_SES_FROM_EMAIL 이 필요합니다.',
      );
    logger.log('메일: AWS SES');
    return new SesMailDriver(
      region,
      from,
      config.get<string>('AWS_SES_CONFIGURATION_SET'),
    );
  }
  if (config.get<string>('NODE_ENV') === 'production') {
    throw new Error(
      '운영 환경에서는 MAIL_DRIVER=ses 설정이 필요합니다. (개발 메일함 드라이버는 실제로 발송하지 않습니다)',
    );
  }
  logger.log('메일: 개발 메일함 (backend/.mail-outbox, 실제 발송 안 함)');
  return new LogMailDriver(
    config.get<string>('MAIL_OUTBOX_DIR') || '.mail-outbox',
  );
}

/** 메일 (STEP 16) — 인증·재설정은 AuthModule 이, 거래 안내는 거래 이벤트 리스너가 쓴다 */
@Global()
@Module({
  imports: [BookingModule],
  providers: [
    {
      provide: MAIL_DRIVER,
      useFactory: createMailDriver,
      inject: [ConfigService],
    },
    MailService,
    MailQueue,
    TradeMailListener,
  ],
  exports: [MailService, MailQueue],
})
export class MailModule {}
