/**
 * 기존 회원 지갑 백필 — `npm run wallet:backfill`
 *
 * STEP 8 이전에 가입한 회원에게 지갑을 만들고 초기 코인(3 TC)을 1번 지급한다.
 * - 회원마다 별도 트랜잭션: 한 명이 실패해도 다른 회원 처리에는 영향 없음
 * - 멱등: 원장 idempotencyKey(grant:initial:{회원ID}) UNIQUE → 여러 번 실행해도 중복 지급되지 않는다
 * - 데이터를 삭제·초기화하지 않는다. 지갑·원장 행을 "추가"만 한다.
 */
import { PrismaService } from '../service/prisma/prisma.service.js';
import { WalletService } from '../service/wallet/wallet.service.js';

const prisma = new PrismaService();
const wallet = new WalletService(prisma);

async function main() {
  const members = await prisma.member.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  let granted = 0;
  let skipped = 0;
  for (const { id } of members) {
    const done = await prisma.$transaction(async (tx) => {
      await wallet.lockWallets(tx, [id]); // 가입 직후 동시 실행과 겹쳐도 같은 지갑을 순서대로 처리
      return wallet.grantInitial(tx, id);
    });
    if (done) granted += 1;
    else skipped += 1;
  }
  console.log(`[wallet:backfill] 회원 ${members.length}명 · 새로 지급 ${granted}명 · 이미 지급됨 ${skipped}명`);
}

main()
  .catch((e: unknown) => {
    console.error('[wallet:backfill] 실패', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
