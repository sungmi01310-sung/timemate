import { HttpException, HttpStatus } from '@nestjs/common';
import {
  PAYMENT_RETRYABLE,
  type PaymentErrorCode,
} from '../../config/payment.constants.js';

const STATUS: Record<PaymentErrorCode, HttpStatus> = {
  INSUFFICIENT_BALANCE: HttpStatus.CONFLICT,
  INVALID_COIN_AMOUNT: HttpStatus.BAD_REQUEST,
  INVALID_TRADE_STATUS: HttpStatus.CONFLICT,
  TRADE_NOT_FOUND: HttpStatus.NOT_FOUND,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  COIN_ALREADY_LOCKED: HttpStatus.CONFLICT,
  ALREADY_SETTLED: HttpStatus.CONFLICT,
  ALREADY_REFUNDED: HttpStatus.CONFLICT,
  IDEMPOTENCY_CONFLICT: HttpStatus.UNPROCESSABLE_ENTITY,
  IDEMPOTENCY_KEY_INVALID: HttpStatus.BAD_REQUEST,
  TRANSACTION_CONFLICT: HttpStatus.CONFLICT,
  DATABASE_ERROR: HttpStatus.SERVICE_UNAVAILABLE,
};

/**
 * 결제·거래 오류 — 기존 Nest 오류 형식({ statusCode, message, error })에 code·retryable 을 더한다.
 * (기존 클라이언트는 message 만 읽어도 그대로 동작)
 */
export class PaymentException extends HttpException {
  constructor(
    readonly code: PaymentErrorCode,
    message: string,
  ) {
    const status = STATUS[code];
    super(
      {
        statusCode: status,
        message,
        error: HttpStatus[status],
        code,
        retryable: PAYMENT_RETRYABLE[code],
      },
      status,
    );
  }
}
