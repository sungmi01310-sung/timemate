import { Prisma } from '@prisma/client';
import { describeError } from './error-log.util.js';

describe('describeError', () => {
  it('Prisma 오류는 종류·코드만 — 메시지 속 쿼리 인자(채팅 본문)를 남기지 않는다', () => {
    const e = new Prisma.PrismaClientKnownRequestError(
      'Invalid create { content: "비밀 메시지" }',
      {
        code: 'P2002',
        clientVersion: 'test',
      },
    );
    const out = describeError(e);
    expect(out).toBe('PrismaClientKnownRequestError P2002');
    expect(out).not.toContain('비밀 메시지');
  });

  it('Prisma 검증 오류도 인자를 남기지 않는다', () => {
    const e = new Prisma.PrismaClientValidationError(
      'Argument content: "비밀 메시지"',
      { clientVersion: 'test' },
    );
    expect(describeError(e)).not.toContain('비밀 메시지');
  });

  it('그 밖의 오류는 스택', () => {
    expect(describeError(new Error('boom'))).toContain('boom');
    expect(describeError('x')).toBe('x');
  });
});
