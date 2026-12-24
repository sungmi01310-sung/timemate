import { MailService } from './mail.service.js';
import { MailError, maskEmail, type MailDriver } from './mail.driver.js';
import { MailTemplates, escapeHtml } from './mail-templates.js';
import { mailEventId } from './mail-queue.service.js';

const message = {
  to: 'mate@timemate.kr',
  subject: 's',
  html: '<p>h</p>',
  text: 't',
  template: 'TEST',
};

function driverFailing(...errors: (MailError | Error | null)[]) {
  const send = vi.fn();
  for (const e of errors) {
    if (e) send.mockRejectedValueOnce(e);
    else send.mockResolvedValueOnce({ messageId: 'ok' });
  }
  return { name: 'ses', send } as unknown as MailDriver & {
    send: ReturnType<typeof vi.fn>;
  };
}
const noSleep = () => Promise.resolve();

describe('MailService — 외부 메일 API 오류 처리', () => {
  it('일시 오류(처리 안 된 것이 확실)는 제한적으로 재시도 후 성공', async () => {
    const d = driverFailing(new MailError('retryable', 'Throttling'), null);
    const r = await new MailService(d).send(message, 3, noSleep);
    expect(r).toEqual({ ok: true, attempts: 2 });
    expect(d.send).toHaveBeenCalledTimes(2);
  });

  it('재시도는 최대 3회 — 무한 재시도 없음', async () => {
    const e = new MailError('retryable', '503');
    const d = driverFailing(e, e, e, e, e);
    const r = await new MailService(d).send(message, 3, noSleep);
    expect(r).toMatchObject({ ok: false, kind: 'retryable', attempts: 3 });
    expect(d.send).toHaveBeenCalledTimes(3);
  });

  it('응답 유실(이미 발송됐을 수 있음)은 다시 보내지 않는다 — 중복 메일 방지', async () => {
    const d = driverFailing(new MailError('ambiguous', 'TimeoutError'), null);
    const r = await new MailService(d).send(message, 3, noSleep);
    expect(r).toMatchObject({ ok: false, kind: 'ambiguous', attempts: 1 });
    expect(d.send).toHaveBeenCalledTimes(1);
  });

  it('권한·주소 오류(영구)는 바로 중단', async () => {
    const d = driverFailing(new MailError('permanent', 'MessageRejected'));
    expect(await new MailService(d).send(message, 3, noSleep)).toMatchObject({
      ok: false,
      kind: 'permanent',
      attempts: 1,
    });
  });

  it('예외를 밖으로 던지지 않는다 (가입·거래를 실패시키지 않음)', async () => {
    const d = driverFailing(new Error('boom'));
    await expect(
      new MailService(d).send(message, 3, noSleep),
    ).resolves.toMatchObject({ ok: false, kind: 'unknown' });
  });
});

describe('메일 템플릿', () => {
  it('회원 입력값은 HTML 로 해석되지 않는다', () => {
    const m = MailTemplates.bookingRequested({
      nickname: '<img src=x onerror=alert(1)>',
      counterpart: '"><script>x</script>',
      talentTitle: 'React & <b>TS</b>',
      startAt: new Date('2026-12-24T10:00:00Z'),
      coins: 2,
      link: 'http://localhost:3100/my/trades/1',
    });
    expect(m.html).not.toMatch(/<script>|<img src=x/);
    expect(m.html).toContain('React &amp; &lt;b&gt;TS&lt;/b&gt;');
    expect(m.text).toContain('React & <b>TS</b>'); // 텍스트 본문은 원문 그대로
    expect(m.subject.startsWith('[TIMEMATE]')).toBe(true);
  });

  it('일정은 한국 시간으로 표시', () => {
    const m = MailTemplates.bookingConfirmed({
      nickname: 'a',
      counterpart: 'b',
      talentTitle: 't',
      startAt: new Date('2026-12-24T10:00:00Z'),
      coins: 1,
      link: 'l',
    });
    expect(m.text).toMatch(/19:00/);
  });

  it('비밀번호 재설정 메일에는 비밀번호가 들어가지 않고 링크만', () => {
    const m = MailTemplates.passwordReset({
      link: 'http://localhost:3100/reset-password?token=abc',
      minutes: 30,
    });
    expect(m.text).toContain('reset-password?token=abc');
    expect(m.text).not.toMatch(/비밀번호는\s*:/);
  });

  it('escapeHtml', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });
});

describe('메일 대기열 중복 방지 키', () => {
  it('같은 원인 이벤트·수신자·템플릿 → 같은 ID (DB UNIQUE 로 한 번만 등록)', () => {
    const a = mailEventId('evt-1', 7, 'BOOKING_CONFIRMED');
    expect(a).toBe(mailEventId('evt-1', 7, 'BOOKING_CONFIRMED'));
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(a).not.toBe(mailEventId('evt-1', 8, 'BOOKING_CONFIRMED'));
    expect(a).not.toBe(mailEventId('evt-2', 7, 'BOOKING_CONFIRMED'));
  });

  it('로그용 주소 마스킹', () => {
    expect(maskEmail('mate@timemate.kr')).toBe('ma***@timemate.kr');
  });
});
