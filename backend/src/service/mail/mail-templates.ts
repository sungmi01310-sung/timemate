/**
 * 메일 템플릿 (STEP 16) — HTML + 텍스트 본문을 함께 만든다.
 * 회원이 입력한 값(닉네임·재능 제목)은 반드시 escapeHtml 을 거친다. 비밀번호·토큰 원문은 링크 안에만 들어간다.
 */

export type MailTemplate =
  | 'EMAIL_VERIFICATION'
  | 'PASSWORD_RESET'
  | 'BOOKING_REQUESTED'
  | 'BOOKING_CONFIRMED'
  | 'BOOKING_CANCELLED'
  | 'TRADE_COMPLETED'
  | 'SETTLEMENT_COMPLETED';

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] ?? c,
  );
}

const KST = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
export const formatKst = (d: Date) => KST.format(d);

interface Block {
  title: string;
  /** 문단 (이미 안전한 HTML 이 아니라 평문 — 여기서 escape 한다) */
  lines: string[];
  rows?: [string, string][];
  action?: { label: string; url: string };
  footnote?: string;
}

/** 공통 레이아웃 — 메일 클라이언트 호환을 위해 표·인라인 스타일만 사용 (외부 이미지·스크립트 없음) */
function layout(b: Block): RenderedMail {
  const rows = (b.rows ?? [])
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;color:#64748b;width:96px;vertical-align:top">${escapeHtml(k)}</td><td style="padding:6px 0;color:#0f172a">${escapeHtml(v)}</td></tr>`,
    )
    .join('');
  const html = `<!doctype html><html lang="ko"><body style="margin:0;background:#f1f5fb;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px;border:1px solid #e2e8f0">
<tr><td style="font-size:14px;font-weight:700;color:#2563eb;letter-spacing:.02em">TIMEMATE</td></tr>
<tr><td style="padding-top:16px;font-size:20px;font-weight:700;color:#0f172a">${escapeHtml(b.title)}</td></tr>
${b.lines.map((l) => `<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#334155">${escapeHtml(l)}</td></tr>`).join('')}
${rows ? `<tr><td style="padding-top:16px"><table role="presentation" width="100%" style="font-size:14px;border-top:1px solid #e2e8f0">${rows}</table></td></tr>` : ''}
${b.action ? `<tr><td style="padding-top:24px"><a href="${escapeHtml(b.action.url)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 20px;border-radius:10px">${escapeHtml(b.action.label)}</a></td></tr>` : ''}
${b.footnote ? `<tr><td style="padding-top:24px;font-size:13px;line-height:1.6;color:#94a3b8">${escapeHtml(b.footnote)}</td></tr>` : ''}
</table>
<p style="font-size:12px;color:#94a3b8;margin-top:16px">이 메일은 발신 전용입니다.</p>
</td></tr></table></body></html>`;
  const text = [
    `[TIMEMATE] ${b.title}`,
    '',
    ...b.lines,
    ...(b.rows?.length ? ['', ...b.rows.map(([k, v]) => `${k}: ${v}`)] : []),
    ...(b.action ? ['', `${b.action.label}: ${b.action.url}`] : []),
    ...(b.footnote ? ['', b.footnote] : []),
  ].join('\n');
  return { subject: `[TIMEMATE] ${b.title}`, html, text };
}

export interface TradeMailData {
  nickname: string;
  counterpart: string;
  talentTitle: string;
  startAt: Date;
  coins: number;
  link: string;
}

export const MailTemplates = {
  emailVerification: (d: { nickname: string; link: string; minutes: number }) =>
    layout({
      title: '이메일 주소를 인증해 주세요',
      lines: [
        `${d.nickname}님, TIMEMATE 가입을 환영합니다.`,
        '아래 버튼을 눌러 이 이메일 주소가 본인 것인지 확인해 주세요.',
      ],
      action: { label: '이메일 인증하기', url: d.link },
      footnote: `링크는 ${d.minutes}분 동안 한 번만 사용할 수 있어요. 직접 요청하지 않았다면 이 메일을 무시해 주세요.`,
    }),

  passwordReset: (d: { link: string; minutes: number }) =>
    layout({
      title: '비밀번호 재설정 안내',
      lines: [
        '비밀번호 재설정 요청을 받았어요. 아래 버튼에서 새 비밀번호를 정해 주세요.',
        '재설정하면 로그인된 모든 기기에서 로그아웃됩니다.',
      ],
      action: { label: '새 비밀번호 설정', url: d.link },
      footnote: `링크는 ${d.minutes}분 동안 한 번만 사용할 수 있어요. 직접 요청하지 않았다면 이 메일을 무시해 주세요 — 비밀번호는 바뀌지 않습니다.`,
    }),

  bookingRequested: (d: TradeMailData) =>
    layout({
      title: '새 재능 신청이 도착했어요',
      lines: [
        `${d.nickname}님, ${d.counterpart}님이 재능을 신청했어요. 일정을 확인하고 수락 여부를 알려 주세요.`,
      ],
      rows: [
        ['재능', d.talentTitle],
        ['일정', formatKst(d.startAt)],
        ['신청자', d.counterpart],
        ['필요 코인', `${d.coins} 코인`],
      ],
      action: { label: '신청 확인하기', url: d.link },
    }),

  bookingConfirmed: (d: TradeMailData) =>
    layout({
      title: '예약이 확정되었어요',
      lines: [
        `${d.nickname}님, ${d.counterpart}님과의 예약이 확정되었어요.`,
        '거래 코인은 완료 확인 전까지 안전하게 보관됩니다.',
      ],
      rows: [
        ['재능', d.talentTitle],
        ['일정', formatKst(d.startAt)],
        ['상대', d.counterpart],
        ['코인', `${d.coins} 코인`],
      ],
      action: { label: '예약 보기', url: d.link },
    }),

  bookingCancelled: (d: TradeMailData) =>
    layout({
      title: '예약이 취소되었어요',
      lines: [
        `${d.nickname}님, ${d.counterpart}님과의 예약이 취소되었어요.`,
        '보관 중이던 코인이 있었다면 신청자에게 돌려드렸어요.',
      ],
      rows: [
        ['재능', d.talentTitle],
        ['일정', formatKst(d.startAt)],
      ],
      action: { label: '예약 내역 보기', url: d.link },
    }),

  tradeCompleted: (d: TradeMailData) =>
    layout({
      title: '거래가 완료되었어요',
      lines: [
        `${d.nickname}님, ${d.counterpart}님과의 거래가 완료되었어요. 즐거운 시간이었길 바라요.`,
        '교환 후기를 남기면 다른 회원에게 큰 도움이 돼요.',
      ],
      rows: [
        ['재능', d.talentTitle],
        ['사용 코인', `${d.coins} 코인`],
      ],
      action: { label: '거래 내역 보기', url: d.link },
    }),

  settlementCompleted: (d: TradeMailData) =>
    layout({
      title: 'Time Coin 정산이 완료되었어요',
      lines: [
        `${d.nickname}님, ${d.counterpart}님과의 거래가 완료되어 코인이 정산되었어요.`,
      ],
      rows: [
        ['재능', d.talentTitle],
        ['정산 코인', `+${d.coins} 코인`],
      ],
      action: { label: '코인 내역 보기', url: d.link },
    }),
};
