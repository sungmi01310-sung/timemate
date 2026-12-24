import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { detectImageType, processImage } from './image-processor.js';
import { LocalStorageDriver } from './local-storage.driver.js';
import { UploadService } from './upload.service.js';
import { OBJECT_KEY_REGEX } from './storage.driver.js';

/** 실제 sharp 로 테스트 이미지를 만든다 (모의 객체 아님) */
const make = (
  w: number,
  h: number,
  format: 'jpeg' | 'png' | 'webp',
  withExif = false,
) => {
  let img = sharp({
    create: {
      width: w,
      height: h,
      channels: 3,
      background: { r: 30, g: 90, b: 200 },
    },
  });
  if (withExif)
    img = img.withExif({
      IFD0: { Make: 'SecretCam', Copyright: 'GPS-LEAK-TEST' },
    });
  return img.toFormat(format).toBuffer();
};

describe('processImage — 실제 형식·디코딩 검증과 재인코딩', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    '%s → WEBP 로 다시 저장, 크기·체크섬 반환',
    async (fmt) => {
      const out = await processImage(await make(640, 480, fmt), 1920);
      expect(detectImageType(out.data)).toBe('webp');
      expect([out.width, out.height]).toEqual([640, 480]);
      expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);
    },
  );

  it('EXIF(촬영 기기·위치 등)는 결과에 남지 않는다', async () => {
    const src = await make(200, 200, 'jpeg', true);
    expect(src.includes(Buffer.from('GPS-LEAK-TEST'))).toBe(true);
    const out = await processImage(src, 1920);
    expect(out.data.includes(Buffer.from('GPS-LEAK-TEST'))).toBe(false);
    expect((await sharp(out.data).metadata()).exif).toBeUndefined();
  });

  it('긴 변을 용도별 최대 크기로 줄인다 (확대는 하지 않음)', async () => {
    const big = await processImage(await make(3000, 1500, 'png'), 1024);
    expect([big.width, big.height]).toEqual([1024, 512]);
    const small = await processImage(await make(300, 200, 'png'), 1024);
    expect([small.width, small.height]).toEqual([300, 200]);
  });

  it.each([
    [
      'SVG',
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      ),
    ],
    [
      'HTML',
      Buffer.from('<!doctype html><html><script>alert(1)</script></html>'),
    ],
    ['실행 파일(MZ)', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)])],
    ['GIF', Buffer.from('GIF89a' + '\0'.repeat(100))],
  ])('%s → UNSUPPORTED_FILE_TYPE', async (_n, buf) => {
    await expect(processImage(buf, 1920)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE_TYPE',
    });
  });

  it('PNG 시그니처만 붙인 가짜 파일 → INVALID_IMAGE (디코딩 불가)', async () => {
    const fake = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('<html>not a png</html>'),
    ]);
    await expect(processImage(fake, 1920)).rejects.toMatchObject({
      code: 'INVALID_IMAGE',
    });
  });

  it('잘린(손상된) JPEG → INVALID_IMAGE', async () => {
    const jpg = await make(800, 600, 'jpeg');
    await expect(
      processImage(jpg.subarray(0, Math.floor(jpg.length / 2)), 1920),
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
  });

  it('확장자·형식 위장: JPEG 내용인데 WEBP 로 선언해도 실제 형식으로 판단', async () => {
    expect(detectImageType(await make(50, 50, 'jpeg'))).toBe('jpg');
  });

  it('이미지 뒤에 HTML 을 덧붙인 파일(polyglot) → 재인코딩 결과에 덧붙인 내용이 없다', async () => {
    const poly = Buffer.concat([
      await make(100, 100, 'png'),
      Buffer.from('<script>alert("x")</script>'),
    ]);
    const out = await processImage(poly, 1920);
    expect(out.data.includes(Buffer.from('<script>'))).toBe(false);
  });

  it('해상도 범위 밖 (너무 작음·너무 큼) → IMAGE_DIMENSION_INVALID', async () => {
    await expect(
      processImage(await make(8, 8, 'png'), 1920),
    ).rejects.toMatchObject({ code: 'IMAGE_DIMENSION_INVALID' });
    await expect(
      processImage(await make(8100, 20, 'png'), 1920),
    ).rejects.toMatchObject({ code: 'IMAGE_DIMENSION_INVALID' });
  });
});

describe('LocalStorageDriver — 서명 URL', () => {
  const root = mkdtempSync(join(tmpdir(), 'tm-store-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const driver = new LocalStorageDriver(root, 'http://api', 'test-secret');
  const KEY = 'staging/profile/3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f';

  it('업로드 토큰은 key·형식·최대 용량을 담고, 다운로드 용도로는 쓸 수 없다', async () => {
    const t = await driver.createUploadTarget(KEY, 'image/png', 1000, 60);
    const token = t.url.split('/').pop()!;
    expect(driver.verify(token, 'put')).toMatchObject({
      key: KEY,
      type: 'image/png',
      max: 1000,
    });
    expect(driver.verify(token, 'get')).toBeNull();
  });

  it('서명을 바꾸거나 내용을 바꾸면 거절', async () => {
    const token = (
      await driver.createUploadTarget(KEY, 'image/png', 1000, 60)
    ).url
      .split('/')
      .pop()!;
    const [body, mac] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({
        op: 'put',
        key: KEY,
        type: 'image/png',
        max: 999999999,
        exp: 9999999999,
      }),
    ).toString('base64url');
    expect(driver.verify(`${forged}.${mac}`, 'put')).toBeNull();
    expect(driver.verify(`${body}.${mac.slice(0, -2)}xx`, 'put')).toBeNull();
    expect(
      new LocalStorageDriver(root, 'http://api', 'other-secret').verify(
        token,
        'put',
      ),
    ).toBeNull();
  });

  it('만료된 토큰 거절', () => {
    vi.useFakeTimers();
    const token = driver.sign({
      op: 'get',
      key: KEY,
      exp: Math.floor(Date.now() / 1000) + 5,
    });
    vi.advanceTimersByTime(6000);
    expect(driver.verify(token, 'get')).toBeNull();
    vi.useRealTimers();
  });

  it('경로 조작 key 는 서명돼 있어도 거절·저장 불가', async () => {
    expect(OBJECT_KEY_REGEX.test('staging/profile/../../.env')).toBe(false);
    expect(
      driver.verify(
        driver.sign({ op: 'get', key: '../.env', exp: 9999999999 }),
        'get',
      ),
    ).toBeNull();
    await expect(
      driver.putObject('../escape.webp', Buffer.from('x')),
    ).rejects.toMatchObject({ name: 'StorageError' });
  });

  it('최종 객체는 덮어쓰지 않는다 (같은 key 두 번째 저장 실패)', async () => {
    const key = 'chats/2026/12/3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f.webp';
    await driver.putObject(key, Buffer.from('first'));
    await expect(
      driver.putObject(key, Buffer.from('second')),
    ).rejects.toMatchObject({ name: 'StorageError' });
    expect((await driver.getObject(key, 100))?.toString()).toBe('first');
  });

  it('없는 객체 조회·삭제는 오류 없이 처리 (멱등)', async () => {
    const key = 'staging/chat/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    expect(await driver.headObject(key)).toBeNull();
    await expect(driver.deleteObject(key)).resolves.toBeUndefined();
  });
});

describe('UploadService 도우미', () => {
  it('원본 파일명은 표시용으로만 정리 (경로·제어문자 제거)', () => {
    expect(UploadService.cleanName('../../etc/passwd.png')).toBe('passwd.png');
    expect(UploadService.cleanName('C:\\Users\\me\\사진 1.jpg')).toBe(
      '사진 1.jpg',
    );
    expect(UploadService.cleanName('a\u0000b<script>.png')).toBe(
      'abscript.png',
    );
  });

  it('DB 저장 경로 ↔ 파일 ID', () => {
    const id = '3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f';
    expect(UploadService.pathOf(id)).toBe(`/api/files/${id}`);
    expect(UploadService.publicIdOf(`/api/files/${id}`)).toBe(id);
    expect(UploadService.publicIdOf('/uploads/talents/x.webp')).toBeNull();
    expect(UploadService.publicIdOf(`https://evil/api/files/${id}`)).toBeNull();
  });
});
