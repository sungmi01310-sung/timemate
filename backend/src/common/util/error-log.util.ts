import { Prisma } from '@prisma/client';

/**
 * 로그에 남길 오류 설명 (STEP 14)
 * Prisma 오류 메시지에는 쿼리 인자(채팅 본문·알림 내용 등)가 들어갈 수 있어 종류·코드만 남긴다.
 * 그 밖의 오류는 스택을 남긴다 (코드 위치 — 사용자 입력 값은 들어가지 않는다).
 */
export function describeError(e: unknown): string {
  if (
    e instanceof Prisma.PrismaClientKnownRequestError ||
    e instanceof Prisma.PrismaClientUnknownRequestError ||
    e instanceof Prisma.PrismaClientInitializationError ||
    e instanceof Prisma.PrismaClientValidationError ||
    e instanceof Prisma.PrismaClientRustPanicError
  ) {
    const { code, errorCode } = e as { code?: string; errorCode?: string };
    const c = code ?? errorCode;
    return `${e.name}${c ? ` ${c}` : ''}`;
  }
  return e instanceof Error ? (e.stack ?? e.message) : String(e);
}
