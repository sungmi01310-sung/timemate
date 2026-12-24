import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import {
  SESv2Client,
  SendEmailCommand,
  SESv2ServiceException,
} from '@aws-sdk/client-sesv2';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** 로그·개발 메일함 구분용 (본문·토큰은 로그에 남기지 않는다) */
  template: string;
}

/**
 * 메일 발송 오류 분류 — 재시도 여부를 정한다
 * - retryable: 요청이 처리되지 않은 것이 확실한 일시 오류 (연결 실패·요청 한도·5xx 응답) → 제한적으로 재시도
 * - ambiguous: 요청은 보냈는데 응답을 못 받음 (시간 초과·연결 끊김) → 이미 발송됐을 수 있어 자동 재발송하지 않는다
 * - permanent: 주소 오류·권한·발신자 미인증·Sandbox 수신자 제한 → 재시도해도 안 됨
 */
export class MailError extends Error {
  constructor(
    readonly kind: 'retryable' | 'ambiguous' | 'permanent',
    readonly detail: string,
  ) {
    super(`mail ${kind}: ${detail}`);
    this.name = 'MailError';
  }
}

export interface MailDriver {
  readonly name: 'log' | 'ses';
  send(message: MailMessage): Promise<{ messageId: string }>;
}

export const MAIL_DRIVER = Symbol('MAIL_DRIVER');

/** 수신 주소 마스킹 (로그용) — ab***@example.com */
export function maskEmail(email: string) {
  const [local, domain] = email.split('@');
  return `${(local ?? '').slice(0, 2)}***@${domain ?? ''}`;
}

/**
 * 개발용 메일 드라이버 — 실제로 보내지 않고 backend/.mail-outbox/ 에 JSON 으로 저장한다 (Git 제외).
 * 서버 로그에는 템플릿 이름과 마스킹한 주소만 남긴다 (인증 링크·토큰은 로그에 남기지 않음).
 * 운영(NODE_ENV=production)에서는 쓰지 않는다 — 모듈이 SES 설정을 요구한다.
 */
export class LogMailDriver implements MailDriver {
  readonly name = 'log' as const;
  private readonly logger = new Logger('Mail(dev)');
  readonly dir: string;

  constructor(dir: string) {
    this.dir = resolve(dir);
  }

  async send(message: MailMessage) {
    const messageId = `dev-${randomUUID()}`;
    await mkdir(this.dir, { recursive: true });
    await writeFile(
      join(this.dir, `${Date.now()}-${messageId}.json`),
      JSON.stringify({ messageId, ...message }, null, 2),
    );
    this.logger.log(
      `[개발 메일함] ${message.template} → ${maskEmail(message.to)} (실제 발송 안 함)`,
    );
    return { messageId };
  }
}

const PERMANENT = new Set([
  'MessageRejected',
  'MailFromDomainNotVerifiedException',
  'AccountSuspendedException',
  'SendingPausedException',
  'NotFoundException',
  'BadRequestException',
  'AccessDeniedException',
  'UnrecognizedClientException',
  'InvalidClientTokenId',
  'CredentialsProviderError',
]);
const RETRYABLE = new Set([
  'TooManyRequestsException',
  'LimitExceededException',
  'ThrottlingException',
  'InternalFailure',
  'ServiceUnavailable',
]);
/** 소켓이 열리기 전 실패 — 요청이 SES 에 닿지 않았다 */
const CONNECT_ERRORS = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

/**
 * AWS SES v2 드라이버
 * - 인증 정보는 SDK 기본 체인(환경변수·공유 설정·EC2 IAM Role). 코드에 키 없음.
 * - SDK 자동 재시도는 끈다(maxAttempts 1): 응답 유실 후 SDK 가 다시 보내면 중복 메일이 될 수 있어서, 재시도 판단은 MailService 가 한다.
 */
export class SesMailDriver implements MailDriver {
  readonly name = 'ses' as const;
  private readonly client: SESv2Client;
  private readonly logger = new Logger('Mail(SES)');

  constructor(
    region: string,
    private readonly from: string,
    private readonly configurationSet?: string,
  ) {
    this.client = new SESv2Client({
      region,
      maxAttempts: 1,
      requestHandler: {
        connectionTimeout: 3000,
        requestTimeout: 10_000,
        throwOnRequestTimeout: true,
      },
    });
  }

  async send(message: MailMessage) {
    try {
      const r = await this.client.send(
        new SendEmailCommand({
          FromEmailAddress: this.from,
          Destination: { ToAddresses: [message.to] },
          Content: {
            Simple: {
              Subject: { Data: message.subject, Charset: 'UTF-8' },
              Body: {
                Html: { Data: message.html, Charset: 'UTF-8' },
                Text: { Data: message.text, Charset: 'UTF-8' },
              },
            },
          },
          ConfigurationSetName: this.configurationSet || undefined,
          EmailTags: [{ Name: 'template', Value: message.template }],
        }),
      );
      return { messageId: r.MessageId ?? 'unknown' };
    } catch (e) {
      throw this.classify(e);
    }
  }

  private classify(e: unknown) {
    const name = (e as { name?: string }).name ?? 'Error';
    const code = (e as NodeJS.ErrnoException).code;
    const status = (e as SESv2ServiceException).$metadata?.httpStatusCode;
    let kind: MailError['kind'];
    if (PERMANENT.has(name) || status === 400 || status === 403)
      kind = 'permanent';
    else if (
      RETRYABLE.has(name) ||
      status === 429 ||
      (status !== undefined && status >= 500) ||
      (code && CONNECT_ERRORS.has(code))
    )
      kind = 'retryable';
    else kind = 'ambiguous'; // 시간 초과·응답 중 연결 끊김 등 — SES 가 이미 보냈을 수 있음
    this.logger.warn(
      `SES 발송 실패: ${name}${status ? ` (${status})` : ''}${code ? ` ${code}` : ''} → ${kind}`,
    );
    return new MailError(kind, `${name}${status ? ` ${status}` : ''}`);
  }
}
