/**
 * 개발용 채팅 데모 데이터 (STEP 16)
 *
 * 실제 API·Socket.IO 를 그대로 거쳐 만든다 — DB 에 직접 쓰지 않는다.
 *   데모 상대 3명 가입(소개: "개발용 데모 계정") → 데모 재능 등록 → 테스트 계정이 신청 → (일부) 수락 → 소켓으로 대화
 * - 거래는 신청(PENDING)·수락(ACCEPTED) 단계까지만 만든다 → Time Coin 잠금·정산이 일어나지 않는다.
 * - 이미지는 저장소 업로드(presigned → 직접 업로드 → complete) 후 파일 ID 만 소켓으로 보낸다.
 *   사람이 나오는 사진은 쓰지 않는다 — 색상표·표 스케치를 코드로 그린 이미지다.
 * - 다시 실행해도 이미 만든 대화는 건너뛴다 (재능 제목 기준).
 *
 * 실행 (개발 서버 4000 이 떠 있어야 함):
 *   TESTER_EMAIL=test@timemate.kr TESTER_PASSWORD=... DEMO_PASSWORD=... node scripts/seed-chat-demo.mjs
 *   API_ORIGIN(기본 http://localhost:4000), WEB_ORIGIN(기본 http://localhost:3100)
 * 비밀번호는 코드에 적지 않는다 — 환경변수로만 받는다.
 */
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { io } from 'socket.io-client';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://localhost:3100';
const API = `${API_ORIGIN}/api`;
const {
  TESTER_EMAIL = 'test@timemate.kr',
  TESTER_PASSWORD,
  DEMO_PASSWORD,
} = process.env;
if (!TESTER_PASSWORD || !DEMO_PASSWORD) {
  console.error('TESTER_PASSWORD, DEMO_PASSWORD 환경변수가 필요해요.');
  process.exit(1);
}
if (
  /\.amazonaws\.com|timemate\.(kr|com)(?!\.local)/.test(
    new URL(API_ORIGIN).hostname,
  )
) {
  console.error('개발 서버에서만 실행하세요.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, cookie, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Origin: WEB_ORIGIN,
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  const setCookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return {
    status: res.status,
    data: json?.data,
    message: json?.message,
    cookie: setCookie,
  };
}
const must = (r, what) => {
  if (r.status >= 300)
    throw new Error(`${what} 실패 (${r.status}) ${r.message ?? ''}`);
  return r.data;
};

async function login(email, password) {
  const r = await api('POST', '/auth/login', undefined, {
    memberEmail: email,
    memberPassword: password,
    rememberMe: false,
  });
  if (r.status >= 300) return null;
  return { id: r.data.id, cookie: r.cookie, nickname: r.data.memberNickname };
}

/** 데모 상대 — 없으면 가입, 있으면 로그인. 소개에 "개발용 데모 계정"을 밝힌다 */
async function demoMember(d) {
  let m = await login(d.email, DEMO_PASSWORD);
  if (!m) {
    must(
      await api('POST', '/auth/register', undefined, {
        memberEmail: d.email,
        memberPassword: DEMO_PASSWORD,
        memberPasswordConfirm: DEMO_PASSWORD,
        memberName: '데모',
        memberNickname: d.nickname,
        agreeTerms: true,
        agreePrivacy: true,
        agreeMarketing: false,
      }),
      `${d.nickname} 가입`,
    );
    m = await login(d.email, DEMO_PASSWORD);
    if (!m) throw new Error(`${d.nickname} 로그인 실패`);
  }
  const me = must(await api('GET', '/auth/me', m.cookie), '내 정보');
  must(
    await api('PATCH', '/members/me/profile', m.cookie, {
      memberNickname: me.memberNickname,
      memberIntroduction: '개발용 데모 계정이에요. 실제 회원이 아닙니다.',
      offerIntroduction: `개발용 데모 계정 — 채팅 화면 확인용으로 만든 ${d.field} 재능 예시예요.`,
      interests: me.interests ?? [],
      offerCategories: [d.category],
      learnCategories: me.learnCategories ?? [],
      skills: me.skills ?? [],
      region: me.region ?? null,
      meetingPreference: me.meetingPreference ?? null,
    }),
    `${d.nickname} 프로필`,
  );
  return m;
}

async function ensureTalent(owner, t) {
  const mine = must(
    await api('GET', '/members/me/talents', owner.cookie),
    '내 재능',
  );
  const found = mine.find((x) => x.title === t.title);
  if (found) return found.id;
  return must(
    await api('POST', '/talents', owner.cookie, {
      title: t.title,
      category: t.category,
      summary: t.summary,
      description: `${t.summary}\n\n※ 개발 환경의 채팅 화면 확인용 데모 재능이에요. 실제로 진행되는 수업이 아닙니다.`,
      offerings: t.offerings,
      targets: ['채팅 화면을 확인하려는 개발자'],
      durationMinutes: 60,
      meetingType: 'ONLINE',
      availability: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        dayOfWeek: d,
        start: '10:00',
        end: '22:00',
      })),
      blockedDates: [],
    }),
    `${t.title} 등록`,
  ).id;
}

let slot = 0;
/** 겹치지 않는 미래 시간대 (KST) */
function nextSlot() {
  const s = slot++;
  const day = 5 + s * 2;
  const d = new Date(Date.now() + 9 * 3600e3 + day * 864e5)
    .toISOString()
    .slice(0, 10);
  return `${d}T${String(14 + (s % 4) * 2).padStart(2, '0')}:00:00+09:00`;
}

/** 사람 없는 예시 이미지 — 색상표 / 표 스케치 */
async function sampleImage(kind) {
  const svg =
    kind === 'palette'
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720"><rect width="960" height="720" fill="#f7f5ef"/>${[
          '#2f6fde',
          '#5b9bf0',
          '#9cc4f7',
          '#e8a33d',
          '#d9603b',
          '#6aa66e',
          '#3f7f5a',
          '#8a6bc2',
        ]
          .map(
            (c, i) =>
              `<circle cx="${150 + (i % 4) * 220}" cy="${230 + Math.floor(i / 4) * 260}" r="86" fill="${c}" fill-opacity="0.82"/>`,
          )
          .join('')}</svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640"><rect width="960" height="640" fill="#ffffff"/><rect x="40" y="40" width="880" height="56" fill="#2f6fde"/>${Array.from(
          { length: 9 },
          (_, r) =>
            Array.from(
              { length: 5 },
              (_, c) =>
                `<rect x="${40 + c * 176}" y="${96 + r * 56}" width="176" height="56" fill="${r % 2 ? '#f3f7fe' : '#ffffff'}" stroke="#c9d6ea"/>`,
            ).join(''),
        ).join(
          '',
        )}<rect x="392" y="320" width="176" height="56" fill="none" stroke="#e8a33d" stroke-width="6"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

async function uploadChatImage(user, roomId, kind) {
  const data = await sampleImage(kind);
  const p = must(
    await api('POST', '/uploads/presigned-url', user.cookie, {
      purpose: 'CHAT',
      fileName: `${kind}.jpg`,
      contentType: 'image/jpeg',
      size: data.length,
      chatRoomId: roomId,
    }),
    '업로드 발급',
  );
  const form = new FormData();
  for (const [k, v] of Object.entries(p.upload.fields)) form.append(k, v);
  form.append('file', new Blob([data], { type: 'image/jpeg' }), `${kind}.jpg`);
  const up = await fetch(p.upload.url, { method: 'POST', body: form });
  if (up.status >= 300) throw new Error(`저장소 업로드 실패 (${up.status})`);
  must(
    await api('POST', `/uploads/${p.fileId}/complete`, user.cookie),
    '업로드 완료',
  );
  return p.fileId;
}

function socketOf(user) {
  return new Promise((resolve, reject) => {
    const s = io(API_ORIGIN, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: { cookie: user.cookie, origin: WEB_ORIGIN },
      reconnection: false,
      forceNew: true,
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', (e) =>
      reject(new Error(`소켓 연결 실패 ${e.message}`)),
    );
  });
}

async function say(sock, roomId, content, attachmentId) {
  const ack = await sock
    .timeout(8000)
    .emitWithAck('message:send', {
      roomId,
      content,
      clientMessageId: randomUUID(),
      ...(attachmentId ? { attachmentId } : {}),
    });
  if (!ack.ok) throw new Error(`메시지 전송 실패 ${ack.code} ${ack.message}`);
  await sleep(1200); // 서버 전송 제한(10초 10건)보다 느리게
}

const PARTNERS = [
  {
    key: 'paint',
    email: 'demo.paint@example.com',
    nickname: '데모_수채화',
    field: '수채화',
    category: 'hobby',
  },
  {
    key: 'sheet',
    email: 'demo.sheet@example.com',
    nickname: '데모_엑셀',
    field: '엑셀',
    category: 'dev',
  },
  {
    key: 'guitar',
    email: 'demo.guitar@example.com',
    nickname: '데모_통기타',
    field: '통기타',
    category: 'music',
  },
];

/** T = 테스트 계정, P = 데모 상대. img: 이미지 메시지 */
const CONVERSATIONS = [
  {
    partner: 'paint',
    accept: true,
    talent: {
      title: '[데모] 수채화 기초 1:1',
      category: 'hobby',
      summary: '물 조절과 번지기부터 차근차근 연습해요',
      offerings: ['물 조절', '번지기'],
    },
    message: '수채화를 처음 배워 보고 싶어요. 준비물이 많이 필요할까요?',
    lines: [
      ['P', '안녕하세요! 신청 확인했어요. 처음이셔도 괜찮아요 😊'],
      ['T', '감사합니다. 물감은 아무 거나 사도 될까요?'],
      [
        'P',
        '입문용 고체 물감 12색이면 충분해요. 붓은 둥근 붓 8호 하나만 있어도 돼요.',
      ],
      ['P', '첫 시간에 쓸 색 조합 예시를 보내 드릴게요.', 'palette'],
      ['T', '오 색이 예쁘네요. 종이는 어떤 걸로 준비할까요?'],
      [
        'P',
        '300g 이상 수채화 전용지를 추천해요. 얇은 종이는 물을 먹으면 울어요.',
      ],
      ['T', '알겠습니다! 그날 화면 공유로 진행하는 거죠?'],
      [
        'P',
        '네, 온라인으로 카메라를 종이 쪽으로 비춰 주시면 같이 보면서 할게요.',
      ],
      ['T', '좋아요. 그때 뵐게요!'],
      ['P', '네 기다릴게요. 궁금한 점 있으면 언제든 남겨 주세요.'],
    ],
  },
  {
    partner: 'sheet',
    accept: true,
    talent: {
      title: '[데모] 엑셀 함수·피벗 기초',
      category: 'dev',
      summary: 'VLOOKUP·SUMIFS·피벗 테이블을 실습 파일로 익혀요',
      offerings: ['함수', '피벗 테이블'],
    },
    message: '업무에서 매달 정리하는 표가 있는데 함수로 줄이고 싶어요.',
    lines: [
      ['P', '안녕하세요. 어떤 표인지 대략 알려 주시면 맞춰서 준비할게요.'],
      [
        'T',
        '이런 식으로 월별 항목을 정리하는데, 표시한 칸을 매번 손으로 계산해요.',
        'sheet',
      ],
      [
        'P',
        '이 구조면 SUMIFS 하나로 해결돼요. 표시한 칸 기준으로 같이 만들어 봐요.',
      ],
      ['T', '피벗 테이블도 같이 배울 수 있을까요?'],
      ['P', '네, 후반 20분은 피벗으로 같은 결과를 만들어 보는 걸로 할게요.'],
      ['T', '좋습니다! 실제 업무 파일 말고 비슷한 예시로 준비할게요.'],
      ['P', '좋아요, 개인정보가 없는 예시 파일이 가장 좋아요.'],
      ['P', '시작 10분 전에 접속 링크를 보내 드릴게요.'],
    ],
  },
  {
    partner: 'guitar',
    accept: false,
    talent: {
      title: '[데모] 통기타 코드 입문',
      category: 'music',
      summary: 'C·G·Am·F 네 개 코드로 한 곡 완성하기',
      offerings: ['기본 코드', '스트로크'],
    },
    message: '기타를 산 지 한 달 됐는데 F 코드가 잘 안 돼요.',
    lines: [
      ['P', '신청 감사해요! F 코드는 다들 처음에 어려워해요.'],
      ['T', '손가락이 너무 아파서 오래 못 치겠어요 ㅠㅠ'],
      ['P', '처음 2주는 원래 그래요. 하루 15분씩 짧게 치는 게 더 좋아요.'],
      ['T', '수락해 주시면 일정 맞춰서 들어갈게요!'],
      ['P', '일정 확인하고 오늘 안에 답드릴게요.'],
      ['P', '혹시 지금 쓰는 기타가 통기타인가요, 클래식 기타인가요?'],
    ],
  },
  {
    partner: 'paint',
    accept: false,
    talent: {
      title: '[데모] 어반 스케치 펜 드로잉',
      category: 'hobby',
      summary: '펜 한 자루로 거리 풍경을 빠르게 담아요',
      offerings: ['펜 선 연습', '원근'],
    },
    message: '수채화 수업 끝나고 스케치도 배워 보고 싶어요.',
    lines: [
      ['P', '두 수업을 같이 들으면 연결해서 진행할 수 있어요.'],
      ['T', '펜은 어떤 걸 준비하면 될까요?'],
      ['P', '0.3mm 방수 펜 하나면 충분해요. 수채화랑 같이 쓰려면 꼭 방수로요!'],
      ['T', '알겠습니다. 수락 기다릴게요.'],
      ['P', '수채화 수업 끝나고 일정 보고 알려 드릴게요.'],
      ['P', '그동안 집 앞 풍경 하나만 연필로 그려 보세요.'],
    ],
  },
];

async function main() {
  const tester = await login(TESTER_EMAIL, TESTER_PASSWORD);
  if (!tester) throw new Error('테스트 계정 로그인 실패');
  const partners = {};
  for (const d of PARTNERS) partners[d.key] = await demoMember(d);
  console.log(
    '데모 상대',
    Object.values(partners)
      .map((p) => `${p.nickname}#${p.id}`)
      .join(', '),
  );

  const rooms = must(
    await api('GET', '/chat/rooms?filter=all', tester.cookie),
    '채팅방 목록',
  );
  const roomList = Array.isArray(rooms) ? rooms : (rooms.items ?? []);
  const testerSock = await socketOf(tester);
  try {
    for (const c of CONVERSATIONS) {
      const P = partners[c.partner];
      if (roomList.some((r) => r.booking?.talentTitle === c.talent.title)) {
        console.log(`건너뜀: ${c.talent.title} (이미 있음)`);
        continue;
      }
      const talentId = await ensureTalent(P, c.talent);
      const booking = must(
        await api('POST', '/bookings', tester.cookie, {
          talentId,
          startAt: nextSlot(),
          message: c.message,
        }),
        `${c.talent.title} 신청`,
      );
      if (c.accept)
        must(
          await api('PATCH', `/bookings/${booking.id}/accept`, P.cookie),
          '수락',
        );
      const room = must(
        await api('GET', `/chat/rooms/by-booking/${booking.id}`, tester.cookie),
        '채팅방',
      );
      const pSock = await socketOf(P);
      try {
        for (const [who, text, img] of c.lines) {
          const [user, sock] = who === 'T' ? [tester, testerSock] : [P, pSock];
          const attachmentId = img
            ? await uploadChatImage(user, room.id, img)
            : undefined;
          await say(sock, room.id, text, attachmentId);
        }
      } finally {
        pSock.close();
      }
      console.log(
        `완료: ${c.talent.title} — 방 ${room.id}, 메시지 ${c.lines.length}건, ${c.accept ? '수락됨' : '신청 대기'}`,
      );
    }
  } finally {
    testerSock.close();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
