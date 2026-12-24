/**
 * 파일 업로드 · 외부 저장소 · 메일 E2E (STEP 16)
 *
 * 실제 서버 프로세스로 검증한다 (모의 객체 아님):
 * - L(4020): 로컬 저장소 드라이버 + 개발 메일함 드라이버
 * - S(4021): S3 드라이버 → 로컬 S3 호환 테스트 컨테이너(127.0.0.1:9010, 볼륨 없음). AWS 는 쓰지 않는다.
 * - DB: timemate_test, Redis: 6381 (개발 DB·Redis 를 쓰지 않는다)
 * - 이미지는 sharp 로 만든 실제 JPEG·PNG. 업로드는 브라우저와 같은 multipart POST 로 저장소에 직접 보낸다.
 *
 * 준비: npm run build · 테스트 DB 마이그레이션 · 테스트 Redis(6381) · S3 테스트 컨테이너(timemate-s3-test)
 *       S3 테스트 인증 정보는 S3_TEST_CREDENTIALS 파일(AWS_ACCESS_KEY_ID=…, AWS_SECRET_ACCESS_KEY=…)에서 읽는다 — 저장소에 올리지 않는다.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { CreateBucketCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createClient } from 'redis';
import sharp from 'sharp';
import {
  connected,
  createBookingRoom,
  createUser,
  emit,
  once,
  cid,
  sleep,
  startServer,
  testDatabaseUrl,
  TEST_REDIS_URL,
  ORIGIN,
  PASS,
  type ServerHandle,
  type TestUser,
} from '../socket/harness.js';
import { LocalStorageDriver } from '../../src/service/upload/local-storage.driver.js';
import { S3StorageDriver } from '../../src/service/upload/s3-storage.driver.js';
import { UploadService } from '../../src/service/upload/upload.service.js';
import { UploadCleanupService } from '../../src/service/upload/upload-cleanup.service.js';
import type { StorageDriver } from '../../src/service/upload/storage.driver.js';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

const S3_ENDPOINT = 'http://127.0.0.1:9010';
const BUCKET = 'timemate-e2e';
const REGION = 'us-east-1';
const SIGNING_SECRET = `e2e-${Date.now()}-signing`;

const work = mkdtempSync(join(tmpdir(), 'tm-upload-e2e-'));
const LOCAL_DIR = join(work, 'storage');
const MAILBOX = join(work, 'mailbox');

function s3Creds() {
  const file = process.env.S3_TEST_CREDENTIALS;
  if (!file) throw new Error('S3_TEST_CREDENTIALS 환경변수(인증 정보 파일 경로)가 필요합니다');
  const env: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^(\w+)=(.*)$/.exec(line.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}

let L: ServerHandle;
let S: ServerHandle;
let db: PrismaClient;
let s3: S3Client;
let redis: ReturnType<typeof createClient>;
let creds: Record<string, string>;

interface Res {
  status: number;
  body: { success?: boolean; message?: string; data?: any; code?: string; retryable?: boolean } | null;
}

async function call(server: ServerHandle, method: string, path: string, user: TestUser | null, body?: unknown): Promise<Res> {
  const res = await fetch(server.api + path, {
    method,
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(user ? { Cookie: user.cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 본문 없음 */
  }
  return { status: res.status, body: json };
}

const image = (w: number, h: number, fmt: 'jpeg' | 'png', color = { r: 37, g: 99, b: 235 }) =>
  sharp({ create: { width: w, height: h, channels: 3, background: color } })
    .withExif({ IFD0: { Make: 'E2E-SECRET-CAMERA' } })
    .toFormat(fmt)
    .toBuffer();
const sha = (b: Buffer | Uint8Array) => createHash('sha256').update(b).digest('hex');

/** 브라우저와 같은 방식 — fields 먼저, file 마지막 */
async function postToStorage(upload: { url: string; fields: Record<string, string> }, data: Buffer, type: string) {
  const form = new FormData();
  for (const [k, v] of Object.entries(upload.fields)) form.append(k, v);
  form.append('file', new Blob([new Uint8Array(data)], { type }), 'x');
  const res = await fetch(upload.url, { method: 'POST', body: form, headers: { Origin: ORIGIN } });
  return res.status;
}

async function presign(server: ServerHandle, user: TestUser, body: Record<string, unknown>) {
  return call(server, 'POST', '/uploads/presigned-url', user, body);
}

/** 발급 → 저장소 직접 업로드 → 완료 */
async function uploadImage(server: ServerHandle, user: TestUser, purpose: string, opts: { data?: Buffer; type?: string; name?: string; chatRoomId?: number } = {}) {
  const data = opts.data ?? (await image(640, 480, 'jpeg'));
  const type = opts.type ?? 'image/jpeg';
  const p = await presign(server, user, { purpose, fileName: opts.name ?? 'photo.jpg', contentType: type, size: data.length, chatRoomId: opts.chatRoomId });
  if (p.status !== 201) throw new Error(`발급 실패 ${p.status} ${p.body?.code}`);
  const up = await postToStorage(p.body!.data.upload, data, type);
  if (up >= 300) throw new Error(`저장소 업로드 실패 ${up}`);
  const c = await call(server, 'POST', `/uploads/${p.body!.data.fileId}/complete`, user);
  return { presigned: p.body!.data, complete: c, fileId: p.body!.data.fileId as string };
}

function driverFor(server: ServerHandle): StorageDriver {
  return server === S
    ? new S3StorageDriver({ region: REGION, bucket: BUCKET, endpoint: S3_ENDPOINT, forcePathStyle: true })
    : new LocalStorageDriver(LOCAL_DIR, L.url, SIGNING_SECRET);
}

async function objectExists(server: ServerHandle, key: string) {
  return (await driverFor(server).headObject(key)) !== null;
}

function mails(to?: string) {
  let files: string[] = [];
  try {
    files = readdirSync(MAILBOX);
  } catch {
    return [];
  }
  return files
    .map((f) => JSON.parse(readFileSync(join(MAILBOX, f), 'utf8')) as { to: string; template: string; subject: string; text: string; html: string })
    .filter((m) => !to || m.to === to);
}
const tokenIn = (text: string, path: string) => new RegExp(`${path}\\?token=([A-Za-z0-9_-]{43})`).exec(text)?.[1] ?? null;

async function waitFor<T>(fn: () => Promise<T | null | undefined> | T | null | undefined, ms = 8000): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(150);
  }
  return null;
}

async function verifiedUser(server: ServerHandle, tag: string) {
  const u = await createUser(server, tag);
  await db.member.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } }); // 픽스처: 인증 완료 상태 (인증 흐름은 아래 메일 테스트에서 따로 검증)
  return u;
}

beforeAll(async () => {
  creds = s3Creds();
  s3 = new S3Client({ region: REGION, endpoint: S3_ENDPOINT, forcePathStyle: true, credentials: { accessKeyId: creds.AWS_ACCESS_KEY_ID, secretAccessKey: creds.AWS_SECRET_ACCESS_KEY } });
  await s3.send(new CreateBucketCommand({ Bucket: BUCKET })).catch((e: { name?: string }) => {
    if (!['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(e.name ?? '')) throw e;
  });
  process.env.AWS_ACCESS_KEY_ID = creds.AWS_ACCESS_KEY_ID; // 테스트 프로세스의 driverFor(S) 용 (S3 테스트 컨테이너 전용 값)
  process.env.AWS_SECRET_ACCESS_KEY = creds.AWS_SECRET_ACCESS_KEY;
  db = new PrismaClient({ datasourceUrl: testDatabaseUrl() });
  redis = createClient({ url: TEST_REDIS_URL });
  await redis.connect();
  const common = { MAIL_DRIVER: 'log', MAIL_OUTBOX_DIR: MAILBOX, UPLOAD_SIGNING_SECRET: SIGNING_SECRET, UPLOAD_CLEANUP_ENABLED: 'false' };
  [L, S] = await Promise.all([
    startServer(4020, { ...common, STORAGE_DRIVER: 'local', LOCAL_STORAGE_DIR: LOCAL_DIR, PUBLIC_API_ORIGIN: 'http://localhost:4020' }),
    startServer(4021, {
      ...common,
      PUBLIC_API_ORIGIN: 'http://localhost:4021',
      STORAGE_DRIVER: 's3',
      AWS_REGION: REGION,
      AWS_S3_BUCKET: BUCKET,
      AWS_S3_ENDPOINT: S3_ENDPOINT,
      AWS_S3_FORCE_PATH_STYLE: 'true',
      AWS_ACCESS_KEY_ID: creds.AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: creds.AWS_SECRET_ACCESS_KEY,
      MAIL_WORKER_ENABLED: 'false',
      OUTBOX_WORKER_ENABLED: 'false',
    }),
  ]);
});

afterAll(async () => {
  await Promise.all([L?.stop(), S?.stop()]);
  await db?.$disconnect();
  await redis?.quit();
  rmSync(work, { recursive: true, force: true });
});

// ═══════════════════════════ S3 · 로컬 공통 ═══════════════════════════
describe.each([
  ['로컬 드라이버', () => L],
  ['S3 드라이버(S3 호환 테스트 저장소)', () => S],
])('업로드 — %s', (_name, server) => {
  let A: TestUser;
  let B: TestUser;
  beforeAll(async () => {
    [A, B] = await Promise.all([createUser(server(), 'upa'), createUser(server(), 'upb')]);
  });

  it('정상 업로드 → 서버 검증 후 VERIFIED, WEBP 재인코딩·EXIF 제거, DB 메타데이터 저장, 임시 객체 삭제', async () => {
    const src = await image(2400, 1200, 'jpeg');
    const { complete, fileId } = await uploadImage(server(), A, 'TALENT', { data: src });
    expect(complete.status).toBe(200);
    expect(complete.body!.data).toMatchObject({ id: fileId, status: 'VERIFIED', mimeType: 'image/webp', width: 1920, height: 960 });
    const row = await db.fileAsset.findUniqueOrThrow({ where: { publicId: fileId } });
    expect(row).toMatchObject({ status: 'VERIFIED', ownerId: A.id, purpose: 'TALENT', declaredType: 'image/jpeg' });
    expect(row.objectKey).toMatch(new RegExp(`^talents/\\d{4}/\\d{2}/${fileId}\\.webp$`));
    expect(row.stagingKey.startsWith('staging/talent/')).toBe(true);
    expect(await objectExists(server(), row.stagingKey)).toBe(false);
    // 공개 주소로 받은 내용 = DB 체크섬, EXIF 없음
    const res = await fetch(complete.body!.data.url);
    expect(res.status).toBe(200);
    const body = Buffer.from(await res.arrayBuffer());
    expect(sha(body)).toBe(row.checksum);
    expect(body.includes(Buffer.from('E2E-SECRET-CAMERA'))).toBe(false);
    expect(src.includes(Buffer.from('E2E-SECRET-CAMERA'))).toBe(true);
    // URL 발급 응답은 영구 주소가 아니다 → DB 에 저장된 서명 URL 없음
    expect(JSON.stringify(row)).not.toMatch(/X-Amz-Signature|\/uploads\/local\//);
  });

  it('잘못된 파일 형식 차단 — 선언 형식·확장자 불일치·SVG 위장·HTML', async () => {
    expect((await presign(server(), A, { purpose: 'PROFILE', fileName: 'a.gif', contentType: 'image/gif', size: 100 })).body?.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect((await presign(server(), A, { purpose: 'PROFILE', fileName: 'a.svg', contentType: 'image/svg+xml', size: 100 })).body?.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect((await presign(server(), A, { purpose: 'PROFILE', fileName: 'a.png', contentType: 'image/jpeg', size: 100 })).body?.code).toBe('UNSUPPORTED_FILE_TYPE');
    // PNG 로 선언하고 SVG(스크립트 포함)를 올림 → 서버가 실제 내용을 보고 거절, FAILED, 임시 객체 삭제
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const r = await uploadImage(server(), A, 'PROFILE', { data: svg, type: 'image/png', name: 'evil.png' });
    expect(r.complete.status).toBe(400);
    expect(r.complete.body?.code).toBe('UNSUPPORTED_FILE_TYPE');
    const row = await db.fileAsset.findUniqueOrThrow({ where: { publicId: r.fileId } });
    expect(row.status).toBe('FAILED');
    expect(await objectExists(server(), row.stagingKey)).toBe(false);
    // 다시 완료 요청해도 사용할 수 없다
    expect((await call(server(), 'POST', `/uploads/${r.fileId}/complete`, A)).body?.code).toBe('FILE_NOT_USABLE');
    // 손상된 JPEG
    const broken = (await image(800, 600, 'jpeg')).subarray(0, 600);
    expect((await uploadImage(server(), A, 'PROFILE', { data: broken })).complete.body?.code).toBe('INVALID_IMAGE');
  });

  it('용량 초과 차단 — 발급 단계(선언 크기)와 저장소 단계(실제 크기) 모두', async () => {
    const big = await presign(server(), A, { purpose: 'PROFILE', fileName: 'big.jpg', contentType: 'image/jpeg', size: 5 * 1024 * 1024 + 1 });
    expect(big.status).toBe(413);
    expect(big.body?.code).toBe('FILE_TOO_LARGE');
    // 작게 선언하고 실제로는 5MB 넘게 보냄 → 저장소가 거절 (S3: content-length-range / 로컬: 서명된 최대 용량)
    const p = await presign(server(), A, { purpose: 'PROFILE', fileName: 'liar.jpg', contentType: 'image/jpeg', size: 1000 });
    const status = await postToStorage(p.body!.data.upload, Buffer.alloc(5 * 1024 * 1024 + 4096, 1), 'image/jpeg');
    expect(status).toBeGreaterThanOrEqual(400);
    expect((await call(server(), 'POST', `/uploads/${p.body!.data.fileId}/complete`, A)).body?.code).toBe('UPLOAD_NOT_FOUND');
  });

  it('업로드 URL 재사용·덮어쓰기 방지 — 검증 후 같은 URL 로 다른 파일을 올려도 최종 파일은 그대로', async () => {
    const first = await image(400, 300, 'png', { r: 0, g: 0, b: 255 });
    const { presigned, complete, fileId } = await uploadImage(server(), A, 'COMMUNITY', { data: first, type: 'image/png', name: 'a.png' });
    expect(complete.status).toBe(200);
    const before = await db.fileAsset.findUniqueOrThrow({ where: { publicId: fileId } });
    // 같은 서명 URL 로 다른 이미지 업로드 시도
    const other = await image(400, 300, 'png', { r: 255, g: 0, b: 0 });
    const reuse = await postToStorage(presigned.upload, other, 'image/png');
    if (server() === L) expect(reuse).toBeGreaterThanOrEqual(400); // 로컬: PENDING 이 아니면 거절
    // 다시 완료 요청 → 같은 결과 (재검증·교체 없음)
    const again = await call(server(), 'POST', `/uploads/${fileId}/complete`, A);
    expect(again.status).toBe(200);
    const after = await db.fileAsset.findUniqueOrThrow({ where: { publicId: fileId } });
    expect(after.checksum).toBe(before.checksum);
    const served = Buffer.from(await (await fetch(complete.body!.data.url)).arrayBuffer());
    expect(sha(served)).toBe(before.checksum);
  });

  it('다른 사용자의 파일은 조회·완료·삭제·연결 모두 404 (존재 여부도 숨김)', async () => {
    const { fileId } = await uploadImage(server(), A, 'PROFILE');
    expect((await call(server(), 'GET', `/uploads/${fileId}`, B)).status).toBe(404);
    expect((await call(server(), 'POST', `/uploads/${fileId}/complete`, B)).status).toBe(404);
    expect((await call(server(), 'DELETE', `/uploads/${fileId}`, B)).status).toBe(404);
    expect((await call(server(), 'PUT', '/members/me/profile-image', B, { fileId })).status).toBe(404);
    expect((await db.fileAsset.findUniqueOrThrow({ where: { publicId: fileId } })).refType).toBeNull();
  });

  it('업로드 전에 완료 요청 → 409 UPLOAD_NOT_FOUND(재시도 가능) → 업로드 후 재시도하면 성공', async () => {
    const data = await image(300, 300, 'jpeg');
    const p = await presign(server(), A, { purpose: 'PROFILE', fileName: 'p.jpg', contentType: 'image/jpeg', size: data.length });
    const early = await call(server(), 'POST', `/uploads/${p.body!.data.fileId}/complete`, A);
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ code: 'UPLOAD_NOT_FOUND', retryable: true });
    expect(await postToStorage(p.body!.data.upload, data, 'image/jpeg')).toBeLessThan(300);
    expect((await call(server(), 'POST', `/uploads/${p.body!.data.fileId}/complete`, A)).status).toBe(200);
  });

  it('만료된 업로드 → 410 UPLOAD_EXPIRED, FAILED 처리', async () => {
    const data = await image(300, 300, 'jpeg');
    const p = await presign(server(), A, { purpose: 'PROFILE', fileName: 'p.jpg', contentType: 'image/jpeg', size: data.length });
    await postToStorage(p.body!.data.upload, data, 'image/jpeg');
    // 픽스처: 만료 시각을 과거로 (기본 5분 대기 대신)
    await db.fileAsset.update({ where: { publicId: p.body!.data.fileId }, data: { expiresAt: new Date(Date.now() - 10 * 60_000) } });
    const r = await call(server(), 'POST', `/uploads/${p.body!.data.fileId}/complete`, A);
    expect(r.status).toBe(410);
    expect((await db.fileAsset.findUniqueOrThrow({ where: { publicId: p.body!.data.fileId } })).status).toBe('FAILED');
  });

  it('파일 삭제 — 미사용 파일은 삭제(객체까지), 사용 중인 파일은 409, 교체되면 이전 파일 정리', async () => {
    const unused = await uploadImage(server(), A, 'PROFILE');
    const row = await db.fileAsset.findUniqueOrThrow({ where: { publicId: unused.fileId } });
    expect((await call(server(), 'DELETE', `/uploads/${unused.fileId}`, A)).status).toBe(200);
    const deleted = await db.fileAsset.findUniqueOrThrow({ where: { publicId: unused.fileId } });
    expect(deleted.status).toBe('DELETED');
    expect(deleted.purgedAt).not.toBeNull();
    expect(await objectExists(server(), row.objectKey!)).toBe(false);
    expect((await fetch(unused.complete.body!.data.url)).status).toBe(404);

    const p1 = await uploadImage(server(), A, 'PROFILE');
    expect((await call(server(), 'PUT', '/members/me/profile-image', A, { fileId: p1.fileId })).status).toBe(200);
    expect((await call(server(), 'DELETE', `/uploads/${p1.fileId}`, A)).body?.code).toBe('FILE_IN_USE');
    const p1Key = (await db.fileAsset.findUniqueOrThrow({ where: { publicId: p1.fileId } })).objectKey!;
    // 프로필 교체 → 이전 파일 DELETED + 객체 삭제
    const p2 = await uploadImage(server(), A, 'PROFILE');
    expect((await call(server(), 'PUT', '/members/me/profile-image', A, { fileId: p2.fileId })).status).toBe(200);
    expect((await db.fileAsset.findUniqueOrThrow({ where: { publicId: p1.fileId } })).status).toBe('DELETED');
    expect(await objectExists(server(), p1Key)).toBe(false);
  });
});

// ═══════════════════════════ 비공개 채팅 이미지 ═══════════════════════════
describe.each([
  ['로컬 드라이버', () => L],
  ['S3 드라이버(S3 호환 테스트 저장소)', () => S],
])('채팅 이미지 — %s', (_name, server) => {
  let P: TestUser; // 제공자
  let R: TestUser; // 신청자
  let X: TestUser; // 제3자
  let roomId: number;
  beforeAll(async () => {
    [P, R, X] = await Promise.all([createUser(server(), 'chp'), createUser(server(), 'chr'), createUser(server(), 'chx')]);
    ({ roomId } = await createBookingRoom(server(), P, R));
  });

  it('두 사용자 간 이미지 전송 — 파일 ID 로 보내고, 상대는 message:new 로 받고, 새로고침해도 남아 있다', async () => {
    const { fileId, complete } = await uploadImage(server(), R, 'CHAT', { chatRoomId: roomId });
    expect(complete.status).toBe(200);
    expect(complete.body!.data.url).toBeTruthy(); // 업로더는 서명 URL 로 미리보기
    const [sr, sp] = await Promise.all([connected(server(), R.cookie), connected(server(), P.cookie)]);
    try {
      await emit(sp, 'chat:join', { roomId });
      const incoming = once<any>(sp, 'message:new', 5000, (m) => m.attachment?.id === fileId);
      const ack = await emit<any>(sr, 'message:send', { roomId, content: '', clientMessageId: cid('img'), attachmentId: fileId });
      expect(ack.ok).toBe(true);
      const sent = (ack as { data: any }).data.message;
      expect(sent).toMatchObject({ type: 'IMAGE', content: '', attachment: { id: fileId } });
      const got = await incoming;
      expect(got).toMatchObject({ id: sent.id, type: 'IMAGE', attachment: { id: fileId, width: 640, height: 480 } });
      // 소켓 이벤트에 이미지 바이너리·저장 경로·서명 URL 이 없다
      expect(JSON.stringify(got)).not.toMatch(/chats\/|X-Amz|private\/|base64/);
      // 영속성: REST 로 다시 조회
      const list = await call(server(), 'GET', `/chat/rooms/${roomId}/messages`, P);
      expect(list.body!.data.items.some((m: any) => m.id === sent.id && m.attachment?.id === fileId)).toBe(true);
      // 상대 참여자는 서명 URL 로 볼 수 있다
      const view = await call(server(), 'GET', `/uploads/${fileId}`, P);
      expect(view.status).toBe(200);
      expect(view.body!.data.urlExpiresAt).toBeTruthy();
      expect((await fetch(view.body!.data.url)).status).toBe(200);
      // 같은 파일로 두 번째 메시지 → 거절
      const reuse = await emit<any>(sr, 'message:send', { roomId, content: '', clientMessageId: cid('img2'), attachmentId: fileId });
      expect(reuse).toMatchObject({ ok: false, code: 'ATTACHMENT_INVALID' });
    } finally {
      sr.disconnect();
      sp.disconnect();
    }
  });

  it('비공개 채팅 이미지 접근 차단 — 비참여자는 파일 ID 를 알아도 조회·공개 주소·업로드 모두 불가', async () => {
    const { fileId } = await uploadImage(server(), R, 'CHAT', { chatRoomId: roomId });
    const s = await connected(server(), R.cookie);
    try {
      expect((await emit<any>(s, 'message:send', { roomId, content: '사진', clientMessageId: cid('p'), attachmentId: fileId })).ok).toBe(true);
    } finally {
      s.disconnect();
    }
    expect((await call(server(), 'GET', `/uploads/${fileId}`, X)).status).toBe(404);
    expect((await fetch(`${server().api}/files/${fileId}`)).status).toBe(404); // 공개 주소로는 채팅 이미지가 나오지 않음
    const key = (await db.fileAsset.findUniqueOrThrow({ where: { publicId: fileId } })).objectKey!;
    if (server() === S) {
      // 버킷은 비공개 — 서명 없이 직접 접근 불가
      expect((await fetch(`${S3_ENDPOINT}/${BUCKET}/${key}`)).status).toBe(403);
    }
    // 남의 채팅방에 업로드 URL 요청 불가
    expect((await presign(server(), X, { purpose: 'CHAT', fileName: 'x.jpg', contentType: 'image/jpeg', size: 100, chatRoomId: roomId })).status).toBe(404);
    // 다른 방용 파일·남의 파일로 메시지 전송 불가
    const otherRoom = (await createBookingRoom(server(), P, X)).roomId;
    const xFile = (await uploadImage(server(), X, 'CHAT', { chatRoomId: otherRoom })).fileId;
    const sx = await connected(server(), X.cookie);
    const sr = await connected(server(), R.cookie);
    try {
      expect(await emit<any>(sx, 'message:send', { roomId: otherRoom, content: '', clientMessageId: cid('x1'), attachmentId: fileId })).toMatchObject({ ok: false, code: 'ATTACHMENT_INVALID' });
      expect(await emit<any>(sr, 'message:send', { roomId, content: '', clientMessageId: cid('x2'), attachmentId: xFile })).toMatchObject({ ok: false, code: 'ATTACHMENT_INVALID' });
    } finally {
      sx.disconnect();
      sr.disconnect();
    }
  });

  it('만료된 다운로드 URL 은 쓸 수 없다', async () => {
    const { fileId } = await uploadImage(server(), R, 'CHAT', { chatRoomId: roomId });
    const key = (await db.fileAsset.findUniqueOrThrow({ where: { publicId: fileId } })).objectKey!;
    let expired: string;
    if (server() === S) {
      expired = await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 1 });
    } else {
      expired = `${L.api}/files/private/${new LocalStorageDriver(LOCAL_DIR, L.url, SIGNING_SECRET).sign({ op: 'get', key, exp: Math.floor(Date.now() / 1000) + 1 })}`;
    }
    expect((await fetch(expired)).status).toBe(200);
    await sleep(2500);
    expect((await fetch(expired)).status).toBeGreaterThanOrEqual(400);
  });
});

// ═══════════════════════════ 기능 연동 ═══════════════════════════
describe('기능 연동 (로컬 드라이버)', () => {
  let A: TestUser;
  beforeAll(async () => {
    A = await createUser(L, 'intg');
  });

  it('프로필 이미지 변경 후 재로그인해도 유지, 공개 주소로 보인다', async () => {
    const { fileId } = await uploadImage(L, A, 'PROFILE');
    const put = await call(L, 'PUT', '/members/me/profile-image', A, { fileId });
    expect(put.status).toBe(200);
    expect(put.body!.data.memberProfile).toBe(`/api/files/${fileId}`);
    const relog = await fetch(`${L.api}/auth/login`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberEmail: A.email, memberPassword: PASS }),
    });
    const cookie = relog.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const me = await call(L, 'GET', '/auth/me', { ...A, cookie });
    expect(me.body!.data.memberProfile).toBe(`/api/files/${fileId}`);
    const img = await fetch(`${L.url}${me.body!.data.memberProfile}`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect(img.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('재능 이미지 등록 후 조회 — 다른 용도 파일·이미 쓴 파일은 연결 불가', async () => {
    const t = await call(L, 'POST', '/talents', A, {
      title: `업로드 E2E 재능 ${Date.now()}`,
      category: 'design',
      summary: '업로드 테스트용 재능입니다',
      description: '이미지 업로드 연동을 확인하기 위한 테스트 재능입니다. 테스트 DB 에만 존재합니다.',
      offerings: ['테스트'],
      targets: ['테스트'],
      durationMinutes: 60,
      meetingType: 'ONLINE',
      availability: [{ dayOfWeek: 1, start: '10:00', end: '12:00' }],
      blockedDates: [],
    });
    const id = t.body!.data.id;
    const profileFile = (await uploadImage(L, A, 'PROFILE')).fileId;
    expect((await call(L, 'PUT', `/talents/${id}/image`, A, { fileId: profileFile })).body?.code).toBe('FILE_NOT_USABLE');
    const { fileId } = await uploadImage(L, A, 'TALENT');
    expect((await call(L, 'PUT', `/talents/${id}/image`, A, { fileId })).status).toBe(200);
    const detail = await call(L, 'GET', `/talents/${id}`, A);
    expect(detail.body!.data.imageUrl).toBe(`http://localhost:4020/api/files/${fileId}`);
    expect((await fetch(detail.body!.data.imageUrl)).status).toBe(200);
    // 같은 파일을 커뮤니티에 다시 쓰기 → 이미 사용 중
    expect((await call(L, 'POST', '/community/images', A, { fileId })).body?.code).toBe('FILE_NOT_USABLE');
  });

  it('커뮤니티 이미지 첨부 → 게시글 조회에 표시', async () => {
    const { fileId } = await uploadImage(L, A, 'COMMUNITY');
    const img = await call(L, 'POST', '/community/images', A, { fileId });
    expect(img.status).toBe(201);
    expect((await call(L, 'POST', '/community/images', A, { fileId })).body?.code).toBe('FILE_IN_USE');
    const post = await call(L, 'POST', '/community/posts', A, { category: 'FREE', title: '업로드 E2E 게시글', content: '이미지 첨부 확인용 게시글입니다. 테스트 DB 에만 있습니다.', tags: [], imageIds: [img.body!.data.id] });
    expect(post.status).toBe(201);
    const got = await call(L, 'GET', `/community/posts/${post.body!.data.id}`, A);
    expect(got.body!.data.images[0].url).toBe(`http://localhost:4020/api/files/${fileId}`);
    expect((await fetch(got.body!.data.images[0].url)).status).toBe(200);
  });

  it('기존 multipart 업로드 API(하위 호환)도 같은 검증·재인코딩을 거친다', async () => {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(await image(500, 500, 'png'))], { type: 'image/png' }), 'legacy.png');
    const res = await fetch(`${L.api}/members/me/profile-image`, { method: 'PUT', body: form, headers: { Origin: ORIGIN, Cookie: A.cookie } });
    expect(res.status).toBe(200);
    const path = (await res.json()).data.memberProfile as string;
    expect(path).toMatch(/^\/api\/files\/[0-9a-f-]{36}$/);
    const row = await db.fileAsset.findUniqueOrThrow({ where: { publicId: path.split('/').pop()! } });
    expect(row).toMatchObject({ status: 'VERIFIED', mimeType: 'image/webp', refType: 'MEMBER_PROFILE' });
    const fake = new FormData();
    fake.append('image', new Blob([Buffer.from('<html><script>1</script></html>')], { type: 'image/png' }), 'x.png');
    expect((await fetch(`${L.api}/members/me/profile-image`, { method: 'PUT', body: fake, headers: { Origin: ORIGIN, Cookie: A.cookie } })).status).toBe(400);
  });
});

// ═══════════════════════════ 정리 작업 ═══════════════════════════
describe('미사용·만료 파일 정리', () => {
  it('만료 PENDING → FAILED, 하루 넘은 미연결 파일 → 삭제, 실제로 쓰이는 파일은 남긴다', async () => {
    const A = await createUser(L, 'clean');
    const driver = new LocalStorageDriver(LOCAL_DIR, L.url, SIGNING_SECRET);
    const uploads = new UploadService(db as never, {} as never, driver, { get: (_k: string, d?: unknown) => d } as never);
    const cleanup = new UploadCleanupService(db as never, uploads);

    const pending = await presign(L, A, { purpose: 'PROFILE', fileName: 'a.jpg', contentType: 'image/jpeg', size: 100 });
    await db.fileAsset.update({ where: { publicId: pending.body!.data.fileId }, data: { expiresAt: new Date(Date.now() - 3600_000) } });
    const orphan = await uploadImage(L, A, 'COMMUNITY');
    const used = await uploadImage(L, A, 'PROFILE');
    await call(L, 'PUT', '/members/me/profile-image', A, { fileId: used.fileId });
    // 픽스처: 둘 다 이틀 전에 검증된 것으로, "used" 는 연결 정보(refType)를 일부러 지움 → 실제 참조 확인이 지켜야 한다
    await db.fileAsset.updateMany({ where: { publicId: { in: [orphan.fileId, used.fileId] } }, data: { verifiedAt: new Date(Date.now() - 2 * 86400_000), refType: null } });
    const orphanKey = (await db.fileAsset.findUniqueOrThrow({ where: { publicId: orphan.fileId } })).objectKey!;

    const r = await cleanup.run();
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect((await db.fileAsset.findUniqueOrThrow({ where: { publicId: pending.body!.data.fileId } })).status).toBe('FAILED');
    expect((await db.fileAsset.findUniqueOrThrow({ where: { publicId: orphan.fileId } })).status).toBe('DELETED');
    expect(await driver.headObject(orphanKey)).toBeNull();
    const kept = await db.fileAsset.findUniqueOrThrow({ where: { publicId: used.fileId } });
    expect(kept).toMatchObject({ status: 'VERIFIED', refType: 'IN_USE' });
    expect((await fetch(`${L.url}/api/files/${used.fileId}`)).status).toBe(200);
  });
});

// ═══════════════════════════ 저장소 장애 ═══════════════════════════
describe('외부 저장소 장애 (S3 테스트 컨테이너 중지)', () => {
  it('저장소가 내려가면 503 STORAGE_UNAVAILABLE(재시도 가능) + 내부 정보 노출 없음 → 복구 후 같은 파일로 완료', async () => {
    const A = await createUser(S, 'down');
    const data = await image(300, 300, 'jpeg');
    const p = await presign(S, A, { purpose: 'PROFILE', fileName: 'p.jpg', contentType: 'image/jpeg', size: data.length });
    expect(await postToStorage(p.body!.data.upload, data, 'image/jpeg')).toBeLessThan(300);
    execFileSync('docker', ['stop', 'timemate-s3-test'], { stdio: 'ignore' });
    try {
      const r = await call(S, 'POST', `/uploads/${p.body!.data.fileId}/complete`, A);
      expect(r.status).toBe(503);
      expect(r.body).toMatchObject({ code: 'STORAGE_UNAVAILABLE', retryable: true });
      expect(JSON.stringify(r.body)).not.toMatch(/9010|timemate-e2e|ECONNREFUSED|AccessKey|amz/i);
      expect((await db.fileAsset.findUniqueOrThrow({ where: { publicId: p.body!.data.fileId } })).status).toBe('PENDING');
    } finally {
      execFileSync('docker', ['start', 'timemate-s3-test'], { stdio: 'ignore' });
    }
    const ok = await waitFor(async () => {
      const r = await call(S, 'POST', `/uploads/${p.body!.data.fileId}/complete`, A);
      return r.status === 200 ? r : null;
    }, 30_000);
    expect(ok?.body?.data.status).toBe('VERIFIED');
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: (await db.fileAsset.findUniqueOrThrow({ where: { publicId: p.body!.data.fileId } })).objectKey! }));
  });
});

// ═══════════════════════════ 이메일 ═══════════════════════════
describe('이메일 인증', () => {
  it('가입 → 인증 메일 → 인증 성공 → 재사용 차단', async () => {
    const u = await createUser(L, 'mail');
    const m = await waitFor(() => mails(u.email).find((x) => x.template === 'EMAIL_VERIFICATION'));
    expect(m).toBeTruthy();
    expect(m!.html).toContain('이메일 인증하기');
    const token = tokenIn(m!.text, '/verify-email')!;
    expect(token).toBeTruthy();
    expect((await call(L, 'GET', '/auth/me', u)).body!.data.emailVerified).toBe(false);
    // Redis 에는 원문이 아니라 해시만
    expect(await redis.exists(`email-verify:${token}`)).toBe(0);
    expect(await redis.exists(`email-verify:${createHash('sha256').update(token).digest('hex')}`)).toBe(1);
    const ok = await call(L, 'POST', '/auth/email-verification/confirm', null, { token });
    expect(ok.status).toBe(200);
    expect((await call(L, 'GET', '/auth/me', u)).body!.data.emailVerified).toBe(true);
    expect((await call(L, 'POST', '/auth/email-verification/confirm', null, { token })).status).toBe(400);
  });

  it('만료된 토큰 → 400 (Redis TTL 만료)', async () => {
    const u = await createUser(L, 'mexp');
    const m = await waitFor(() => mails(u.email).find((x) => x.template === 'EMAIL_VERIFICATION'));
    const token = tokenIn(m!.text, '/verify-email')!;
    await redis.pExpire(`email-verify:${createHash('sha256').update(token).digest('hex')}`, 1);
    await sleep(50);
    expect((await call(L, 'POST', '/auth/email-verification/confirm', null, { token })).status).toBe(400);
    expect((await call(L, 'GET', '/auth/me', u)).body!.data.emailVerified).toBe(false);
  });

  it('재발송 제한(60초) — 재발송하면 이전 링크는 무효', async () => {
    const u = await createUser(L, 'mres');
    const first = await waitFor(() => mails(u.email).find((x) => x.template === 'EMAIL_VERIFICATION'));
    const oldToken = tokenIn(first!.text, '/verify-email')!;
    const r1 = await call(L, 'POST', '/auth/email-verification', u);
    expect(r1.status).toBe(200);
    expect((await call(L, 'POST', '/auth/email-verification', u)).status).toBe(429);
    const second = await waitFor(() => mails(u.email).filter((x) => x.template === 'EMAIL_VERIFICATION')[1]);
    const newToken = tokenIn(second!.text, '/verify-email')!;
    expect(newToken).not.toBe(oldToken);
    expect((await call(L, 'POST', '/auth/email-verification/confirm', null, { token: oldToken })).status).toBe(400);
    expect((await call(L, 'POST', '/auth/email-verification/confirm', null, { token: newToken })).status).toBe(200);
  });
});

describe('비밀번호 재설정', () => {
  it('재설정 메일 → 새 비밀번호 → 기존 로그인 세션·토큰 무효, 가입 여부와 무관한 같은 응답', async () => {
    const u = await createUser(L, 'reset');
    const unknown = await call(L, 'POST', '/auth/forgot-password', null, { memberEmail: `nobody-${Date.now()}@e2e.timemate.test` });
    const known = await call(L, 'POST', '/auth/forgot-password', null, { memberEmail: u.email });
    expect(unknown.status).toBe(known.status);
    expect(unknown.body!.message).toBe(known.body!.message);
    const m = await waitFor(() => mails(u.email).find((x) => x.template === 'PASSWORD_RESET'));
    expect(m!.text).not.toContain(PASS); // 비밀번호는 메일에 없음
    const token = tokenIn(m!.text, '/reset-password')!;
    const NEW = 'newpass9876';
    const r = await call(L, 'POST', '/auth/reset-password', null, { token, newPassword: NEW, newPasswordConfirm: NEW });
    expect(r.status).toBe(200);
    // 기존 세션(쿠키의 Access·Refresh) 무효
    expect((await call(L, 'GET', '/auth/me', u)).status).toBe(401);
    expect((await call(L, 'POST', '/auth/refresh', u)).status).toBe(401);
    // 재사용 차단
    expect((await call(L, 'POST', '/auth/reset-password', null, { token, newPassword: 'another123', newPasswordConfirm: 'another123' })).status).toBe(400);
    const oldLogin = await call(L, 'POST', '/auth/login', null, { memberEmail: u.email, memberPassword: PASS });
    expect(oldLogin.status).toBe(401);
    const newLogin = await call(L, 'POST', '/auth/login', null, { memberEmail: u.email, memberPassword: NEW });
    expect([200, 201]).toContain(newLogin.status);
  });
});

describe('외부 메일 API 오류', () => {
  let failing: ServerHandle;
  let hang: Server;
  let hangConnections = 0;
  afterAll(async () => {
    await failing?.stop();
    hang?.close();
  });

  it('SES 연결 실패(일시 오류) → 제한 재시도 후 포기, 가입은 성공 / 응답 유실(시간 초과) → 재발송하지 않음', async () => {
    hang = createServer((sock) => {
      hangConnections++;
      sock.on('error', () => undefined); // 응답하지 않는 서버 — 요청은 받았지만 답이 없음(응답 유실)
    });
    await new Promise<void>((r) => hang.listen(0, '127.0.0.1', () => r()));
    const hangPort = (hang.address() as { port: number }).port;

    failing = await startServer(4022, {
      MAIL_DRIVER: 'ses',
      AWS_SES_REGION: REGION,
      AWS_SES_FROM_EMAIL: 'no-reply@e2e.timemate.test',
      AWS_ACCESS_KEY_ID: 'E2EDUMMYKEY',
      AWS_SECRET_ACCESS_KEY: 'e2e-dummy-secret-not-real',
      AWS_ENDPOINT_URL_SESV2: 'http://127.0.0.1:9', // 닫힌 포트 → 연결 거부
      STORAGE_DRIVER: 'local',
      LOCAL_STORAGE_DIR: LOCAL_DIR,
      UPLOAD_CLEANUP_ENABLED: 'false',
      MAIL_WORKER_ENABLED: 'false',
      OUTBOX_WORKER_ENABLED: 'false',
    });
    const started = Date.now();
    const u = await createUser(failing, 'sesdown');
    expect(Date.now() - started).toBeLessThan(5000); // 메일 실패가 가입 응답을 붙잡지 않는다
    expect((await call(failing, 'GET', '/auth/me', u)).status).toBe(200);
    const logPath = join(tmpdir(), 'timemate-socket-e2e-4022.log');
    const retried = await waitFor(() => {
      const log = readFileSync(logPath, 'utf8');
      return /EMAIL_VERIFICATION .*attempt=3 kind=retryable \(중단\)/.test(log) ? log : null;
    }, 15_000);
    expect(retried).toBeTruthy();
    expect(retried).not.toMatch(/verify-email\?token=|e2e-dummy-secret/); // 로그에 링크·토큰·비밀값 없음
    await failing.stop();

    // 응답 없는 SES → 10초 시간 초과 → ambiguous → 한 번만 시도
    failing = await startServer(4022, {
      MAIL_DRIVER: 'ses',
      AWS_SES_REGION: REGION,
      AWS_SES_FROM_EMAIL: 'no-reply@e2e.timemate.test',
      AWS_ACCESS_KEY_ID: 'E2EDUMMYKEY',
      AWS_SECRET_ACCESS_KEY: 'e2e-dummy-secret-not-real',
      AWS_ENDPOINT_URL_SESV2: `http://127.0.0.1:${hangPort}`,
      STORAGE_DRIVER: 'local',
      LOCAL_STORAGE_DIR: LOCAL_DIR,
      UPLOAD_CLEANUP_ENABLED: 'false',
      MAIL_WORKER_ENABLED: 'false',
      OUTBOX_WORKER_ENABLED: 'false',
    });
    const before = readFileSync(logPath, 'utf8').length;
    await createUser(failing, 'seshang');
    const ambiguous = await waitFor(() => {
      const log = readFileSync(logPath, 'utf8').slice(before);
      return /EMAIL_VERIFICATION .*attempt=1 kind=ambiguous \(중단\)/.test(log) ? log : null;
    }, 25_000);
    expect(ambiguous).toBeTruthy();
    await sleep(2000);
    expect(hangConnections).toBe(1); // 재발송(두 번째 연결) 없음
  });
});

describe('거래 안내 메일', () => {
  it('신청·확정·완료/정산 메일 — 인증된 이메일에만, 같은 이벤트가 다시 발행돼도 한 번만', async () => {
    const [P, R] = await Promise.all([verifiedUser(L, 'tmp'), verifiedUser(L, 'tmr')]);
    const { bookingId } = await createBookingRoom(L, P, R);
    expect(await waitFor(() => mails(P.email).find((m) => m.template === 'BOOKING_REQUESTED'))).toBeTruthy();

    expect((await call(L, 'PATCH', `/bookings/${bookingId}/accept`, P)).status).toBe(200);
    expect((await call(L, 'POST', `/bookings/${bookingId}/confirm`, R)).status).toBe(200);
    const confirmed = await waitFor(() => {
      const both = [mails(P.email), mails(R.email)].map((l) => l.filter((m) => m.template === 'BOOKING_CONFIRMED').length);
      return both.every((n) => n === 1) ? both : null;
    });
    expect(confirmed).toEqual([1, 1]);

    // 같은 거래 이벤트가 다시 발행되는 상황(최소 1회 전달) 재현: 발행된 Outbox 행을 PENDING 으로 되돌림
    const ev = await db.outboxEvent.findFirstOrThrow({ where: { aggregateType: 'booking', aggregateId: bookingId, eventType: 'trade.confirmed' } });
    await db.outboxEvent.update({ where: { id: ev.id }, data: { status: 'PENDING', availableAt: new Date() } });
    await waitFor(async () => ((await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).status === 'PUBLISHED' ? true : null));
    await sleep(4000);
    expect(mails(R.email).filter((m) => m.template === 'BOOKING_CONFIRMED')).toHaveLength(1);

    // 완료·정산 (시작 시각을 과거로 옮기는 픽스처 — STEP 15 와 같음)
    await db.$executeRaw`UPDATE tbl_booking SET startAt = startAt - INTERVAL 10 DAY, endAt = endAt - INTERVAL 10 DAY WHERE id = ${bookingId}`;
    expect((await call(L, 'POST', `/bookings/${bookingId}/complete`, R)).status).toBe(200);
    expect((await call(L, 'POST', `/bookings/${bookingId}/complete`, P)).status).toBe(200);
    const done = await waitFor(() =>
      mails(R.email).some((m) => m.template === 'TRADE_COMPLETED') && mails(P.email).some((m) => m.template === 'SETTLEMENT_COMPLETED') ? true : null,
    );
    expect(done).toBe(true);
    const settle = mails(P.email).find((m) => m.template === 'SETTLEMENT_COMPLETED')!;
    expect(settle.text).toContain('+1 코인');
    // 메일은 정산에 영향 없음 — 원장 합계 = 지갑
    const w = await db.wallet.findUniqueOrThrow({ where: { memberId: P.id } });
    const sum = await db.coinLedger.aggregate({ where: { walletId: w.id }, _sum: { availableDelta: true, lockedDelta: true } });
    expect([w.availableBalance, w.lockedBalance]).toEqual([sum._sum.availableDelta, sum._sum.lockedDelta]);
  });

  it('인증되지 않은 이메일에는 거래 메일을 보내지 않는다 (기록만)', async () => {
    const [P, R] = await Promise.all([createUser(L, 'tup'), createUser(L, 'tur')]);
    const { bookingId } = await createBookingRoom(L, P, R);
    const row = await waitFor(() => db.outboxEvent.findFirst({ where: { aggregateType: 'mail', aggregateId: bookingId, status: 'PUBLISHED' } }));
    expect(row?.lastError).toBe('SKIPPED_NO_VERIFIED_EMAIL');
    expect(mails(P.email).some((m) => m.template === 'BOOKING_REQUESTED')).toBe(false);
  });
});
