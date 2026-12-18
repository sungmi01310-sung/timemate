/**
 * 예시 챌린지 시드 (개발용) — `npm run challenge:seed`
 *
 *   SEED_CREATOR_EMAIL=someone@timemate.kr npm run challenge:seed
 *
 * - 예시 4개를 isSample=true 로 "추가"만 한다. 기존 데이터를 지우거나 바꾸지 않는다.
 * - 멱등: 같은 제목의 예시 챌린지가 이미 있으면 건너뛴다.
 * - 만든 사람(creator)은 SEED_CREATOR_EMAIL 로 지정한 실제 회원. 지정하지 않으면 실행하지 않는다.
 * - 날짜는 실행일(KST) 기준으로 계산한다.
 */
import { TalentCategory } from '@prisma/client';
import { PrismaService } from '../service/prisma/prisma.service.js';
import { addDays, dateKeyToDbDate, todayKst } from '../common/util/kst-time.util.js';

const prisma = new PrismaService();

const SAMPLES = [
  {
    title: '하루 30분 영어 쉐도잉',
    category: TalentCategory.language,
    description: '매일 짧은 영어 영상을 골라 30분 동안 따라 말해요. 발음과 억양이 자연스러워지는 걸 함께 느껴 봐요.',
    goal: '3주 동안 15번 쉐도잉 인증하기',
    certMethod: '오늘 따라 한 문장과 느낀 점을 적어 주세요. (녹음·캡처 사진은 선택)',
    start: 0,
    days: 21,
    target: 15,
  },
  {
    title: '매일 코딩 1문제 풀기',
    category: TalentCategory.dev,
    description: '알고리즘 문제를 하루 한 개씩 풀고 풀이를 짧게 정리해요. 난이도는 자유!',
    goal: '4주 동안 20문제 풀기',
    certMethod: '푼 문제 이름과 핵심 아이디어를 한두 줄로 적어 주세요.',
    start: 0,
    days: 28,
    target: 20,
  },
  {
    title: '1일 1드로잉',
    category: TalentCategory.design,
    description: '연필 한 자루로 충분해요. 주변 사물을 10분 동안 그려 보며 관찰력을 키워요.',
    goal: '2주 동안 10장 그리기',
    certMethod: '그린 그림 사진과 그린 대상을 남겨 주세요.',
    start: 1,
    days: 14,
    target: 10,
  },
  {
    title: '아침 스트레칭 10분',
    category: TalentCategory.sports,
    description: '하루를 가볍게 시작하는 10분 스트레칭. 몸이 굳은 분도 부담 없이 따라 할 수 있어요.',
    goal: '3주 동안 15번 스트레칭하기',
    certMethod: '스트레칭한 시간과 컨디션을 한 줄로 남겨 주세요.',
    start: 3,
    days: 21,
    target: 15,
  },
];

async function main() {
  const email = process.env.SEED_CREATOR_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error('SEED_CREATOR_EMAIL 환경 변수로 예시 챌린지를 만들 회원 이메일을 지정해 주세요.');
  const creator = await prisma.member.findUnique({ where: { memberEmail: email }, select: { id: true } });
  if (!creator) throw new Error(`회원을 찾을 수 없어요: ${email}`);

  const today = todayKst();
  let created = 0;
  for (const s of SAMPLES) {
    const exists = await prisma.challenge.findFirst({ where: { isSample: true, title: s.title }, select: { id: true } });
    if (exists) continue;
    const startKey = addDays(today, s.start);
    await prisma.challenge.create({
      data: {
        creatorId: creator.id,
        title: s.title,
        category: s.category,
        description: s.description,
        goal: s.goal,
        certMethod: s.certMethod,
        startDate: dateKeyToDbDate(startKey),
        endDate: dateKeyToDbDate(addDays(startKey, s.days - 1)),
        targetCount: s.target,
        isSample: true,
      },
    });
    created += 1;
  }
  console.log(`예시 챌린지: 새로 만든 ${created}개 / 전체 예시 ${SAMPLES.length}개`);
}

main()
  .catch((e: unknown) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
