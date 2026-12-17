import { buildDaySlots, fitsWeeklyRule, overlaps, validateWeeklyRules } from './slot.util.js';
import { kstDateTimeToUtc, toKstIso, toKstParts } from './kst-time.util.js';
import { detectImageType } from '../../service/talent/talent-image.storage.js';

describe('KST 시간 변환', () => {
  it('KST 19:00 은 UTC 10:00 으로 저장되고 +09:00 으로 응답한다', () => {
    const d = kstDateTimeToUtc('2026-12-22', 19 * 60);
    expect(d.toISOString()).toBe('2026-12-22T10:00:00.000Z');
    expect(toKstIso(d)).toBe('2026-12-22T19:00:00+09:00');
  });

  it('KST 자정 직후는 UTC 로 전날이지만 KST 날짜·요일로 해석한다', () => {
    const p = toKstParts(new Date('2026-12-21T15:30:00Z')); // KST 12/22(화) 00:30
    expect(p).toEqual({ dateKey: '2026-12-22', minute: 30, dayOfWeek: 2 });
  });
});

describe('예약 가능 시간 검증', () => {
  it('정상 규칙은 통과', () => {
    expect(validateWeeklyRules([{ dayOfWeek: 1, startMinute: 1140, endMinute: 1320 }], 120)).toBeNull();
  });
  it('30분 단위가 아니면 거절', () => {
    expect(validateWeeklyRules([{ dayOfWeek: 1, startMinute: 1145, endMinute: 1320 }], 60)).toMatch('30분');
  });
  it('시작 ≥ 종료면 거절', () => {
    expect(validateWeeklyRules([{ dayOfWeek: 1, startMinute: 1200, endMinute: 1200 }], 60)).toMatch('늦어야');
  });
  it('구간이 진행 시간보다 짧으면 거절', () => {
    expect(validateWeeklyRules([{ dayOfWeek: 1, startMinute: 1200, endMinute: 1260 }], 120)).toMatch('이상');
  });
  it('같은 요일 겹침은 거절, 맞닿는 건 허용', () => {
    expect(
      validateWeeklyRules([{ dayOfWeek: 3, startMinute: 600, endMinute: 780 }, { dayOfWeek: 3, startMinute: 720, endMinute: 900 }], 60),
    ).toMatch('겹치는');
    expect(
      validateWeeklyRules([{ dayOfWeek: 3, startMinute: 600, endMinute: 720 }, { dayOfWeek: 3, startMinute: 720, endMinute: 900 }], 60),
    ).toBeNull();
  });
});

describe('슬롯 계산', () => {
  const rules = [{ dayOfWeek: 2, startMinute: 19 * 60, endMinute: 22 * 60 }]; // 화 19~22시
  const base = { rules, blockedDates: new Set<string>(), busy: [], duration: 120, now: new Date('2026-12-18T00:00:00Z') };

  it('30분 간격, 시작 + 진행시간 ≤ 종료', () => {
    const [day] = buildDaySlots({ ...base, from: '2026-12-22', to: '2026-12-22' });
    expect(day.slots.map((s) => s.time)).toEqual(['19:00', '19:30', '20:00']);
    expect(day.slots[0]).toMatchObject({ startAt: '2026-12-22T19:00:00+09:00', endAt: '2026-12-22T21:00:00+09:00', available: true });
  });

  it('예약 불가 날짜는 슬롯 없음', () => {
    const [day] = buildDaySlots({ ...base, blockedDates: new Set(['2026-12-22']), from: '2026-12-22', to: '2026-12-22' });
    expect(day).toMatchObject({ blocked: true, slots: [] });
  });

  it('점유된 시간과 겹치는 슬롯은 available=false (끝과 시작이 맞닿는 건 가능)', () => {
    const busy = [{ startAt: kstDateTimeToUtc('2026-12-22', 19 * 60), endAt: kstDateTimeToUtc('2026-12-22', 20 * 60) }];
    const [day] = buildDaySlots({ ...base, busy, from: '2026-12-22', to: '2026-12-22' });
    expect(day.slots.map((s) => [s.time, s.available])).toEqual([['19:00', false], ['19:30', false], ['20:00', true]]);
  });

  it('현재 시각 이전 슬롯은 제외', () => {
    const now = kstDateTimeToUtc('2026-12-22', 19 * 60 + 10);
    const [day] = buildDaySlots({ ...base, now, from: '2026-12-22', to: '2026-12-22' });
    expect(day.slots.map((s) => s.time)).toEqual(['19:30', '20:00']);
  });

  it('fitsWeeklyRule / overlaps', () => {
    expect(fitsWeeklyRule(rules, 2, 20 * 60, 120)).toBe(true);
    expect(fitsWeeklyRule(rules, 2, 20 * 60 + 30, 120)).toBe(false); // 22:30 종료 → 범위 밖
    expect(fitsWeeklyRule(rules, 2, 19 * 60 + 15, 60)).toBe(false); // 30분 단위 아님
    expect(fitsWeeklyRule(rules, 3, 19 * 60, 60)).toBe(false); // 다른 요일
    const t = (h: number) => new Date(Date.UTC(2026, 0, 1, h));
    expect(overlaps(t(1), t(3), t(2), t(4))).toBe(true);
    expect(overlaps(t(1), t(2), t(2), t(3))).toBe(false);
  });
});

describe('이미지 형식 판별 (매직 바이트)', () => {
  it('jpg / png / webp 를 내용으로 판별하고 그 외는 null', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(detectImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'ascii'))).toBe('webp');
    expect(detectImageType(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
    expect(detectImageType(Buffer.from('GIF89a'))).toBeNull();
  });
});
