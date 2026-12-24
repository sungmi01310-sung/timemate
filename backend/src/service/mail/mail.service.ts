import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  MAIL_DRIVER,
  MailError,
  maskEmail,
  type MailDriver,
  type MailMessage,
} from './mail.driver.js';
import { describeError } from '../../common/util/error-log.util.js';

/** 즉시 발송 재시도 — 요청이 처리되지 않은 것이 확실한 오류만, 최대 3회 */
const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [500, 1500];

export interface MailResult {
  ok: boolean;
  /** 실패 종류 — ambiguous 는 이미 발송됐을 수 있음 */
  kind?: MailError['kind'] | 'unknown';
  attempts: number;
}

/**
 * 공통 메일 서비스 (STEP 16)
 *
 * - 회원·결제 DB 트랜잭션 안에서 호출하지 않는다. (트랜잭션이 끝난 뒤, 또는 MailQueue 워커에서)
 * - 실패해도 예외를 밖으로 던지지 않는다 → 이미 끝난 가입·거래·정산이 메일 때문에 실패하지 않는다.
 * - 응답 유실(ambiguous) 은 다시 보내지 않는다 — 같은 메일이 두 번 가는 것보다 사용자가 "재발송"을 누르는 편이 안전하다.
 * - 로그: 템플릿·마스킹 주소·오류 종류만 (본문·링크·토큰 X)
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');

  constructor(@Inject(MAIL_DRIVER) private readonly driver: MailDriver) {}

  get driverName() {
    return this.driver.name;
  }

  /** @param maxAttempts 대기열 워커는 1 (재시도는 대기열이 시간 간격을 두고 한다) */
  async send(
    message: MailMessage,
    maxAttempts = MAX_ATTEMPTS,
    sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  ): Promise<MailResult> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.driver.send(message);
        return { ok: true, attempts: attempt };
      } catch (e) {
        const kind = e instanceof MailError ? e.kind : 'unknown';
        const last = attempt === maxAttempts || kind !== 'retryable';
        this.logger.warn(
          `메일 발송 실패 ${message.template} → ${maskEmail(message.to)} attempt=${attempt} kind=${kind}${last ? ' (중단)' : ''}${
            kind === 'unknown' ? ` ${describeError(e).split('\n')[0]}` : ''
          }`,
        );
        if (last) return { ok: false, kind, attempts: attempt };
        await sleep(BACKOFF_MS[attempt - 1] ?? 1500);
      }
    }
    return { ok: false, kind: 'unknown', attempts: maxAttempts };
  }

  /** 응답을 기다리지 않는 발송 (인증·재설정 메일) — 응답 시간으로 계정 존재 여부를 알 수 없게 */
  sendInBackground(message: MailMessage) {
    void this.send(message).catch(() => undefined);
  }
}
