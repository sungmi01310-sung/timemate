import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import {
  mkdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Logger } from '@nestjs/common';
import {
  OBJECT_KEY_REGEX,
  StorageError,
  type StorageDriver,
  type UploadTarget,
} from './storage.driver.js';

/** 서명 토큰 내용 — 업로드: key·type·max / 다운로드: key */
export interface LocalTokenPayload {
  op: 'put' | 'get';
  key: string;
  type?: string;
  max?: number;
  exp: number;
}

/**
 * 로컬 디스크 저장소 드라이버 (AWS 인증 정보가 없는 개발 환경 기본값)
 *
 * S3 Presigned POST 와 같은 흐름을 서버 서명 URL 로 흉내 낸다:
 * - 업로드: POST /api/uploads/local/{token}  (token = HMAC 서명된 { key, type, max, exp })
 * - 비공개 조회: GET /api/files/private/{token}
 * 저장 위치(LOCAL_STORAGE_DIR, 기본 backend/storage)는 /uploads 정적 제공 폴더 밖이다 → staging·채팅 이미지가 공개 경로로 새지 않는다.
 */
export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local' as const;
  readonly bucket = null;
  private readonly logger = new Logger('LocalStorage');
  readonly rootDir: string;

  constructor(
    rootDir: string,
    private readonly publicOrigin: string,
    private readonly secret: string,
  ) {
    this.rootDir = resolve(rootDir);
  }

  // ── 서명 ──
  sign(payload: LocalTokenPayload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${this.mac(body)}`;
  }

  verify(token: string, op: LocalTokenPayload['op']): LocalTokenPayload | null {
    const [body, mac] = token.split('.');
    if (!body || !mac || token.length > 1024) return null;
    const expected = Buffer.from(this.mac(body));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given))
      return null;
    try {
      const p = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      ) as LocalTokenPayload;
      if (
        p.op !== op ||
        typeof p.key !== 'string' ||
        !OBJECT_KEY_REGEX.test(p.key) ||
        p.exp < Date.now() / 1000
      )
        return null;
      return p;
    } catch {
      return null;
    }
  }

  private mac(body: string) {
    return createHmac('sha256', this.secret).update(body).digest('base64url');
  }

  /** key → 실제 경로 (루트 밖으로 나가면 거절) */
  private pathOf(key: string) {
    if (!OBJECT_KEY_REGEX.test(key))
      throw new StorageError('permanent', 'invalid key');
    const full = resolve(this.rootDir, ...key.split('/'));
    if (!full.startsWith(this.rootDir + sep))
      throw new StorageError('permanent', 'invalid key');
    return full;
  }

  createUploadTarget(
    key: string,
    contentType: string,
    maxBytes: number,
    expiresInSeconds: number,
  ): Promise<UploadTarget> {
    const token = this.sign({
      op: 'put',
      key,
      type: contentType,
      max: maxBytes,
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    });
    return Promise.resolve({
      method: 'POST',
      url: `${this.publicOrigin}/api/uploads/local/${token}`,
      fields: { 'Content-Type': contentType },
    });
  }

  /** 업로드 엔드포인트가 호출 — 임시 파일에 쓴 뒤 이름을 바꿔 반쯤 쓴 파일이 읽히지 않게 한다 */
  async writeStaging(key: string, body: Buffer) {
    const full = this.pathOf(key);
    await mkdir(dirname(full), { recursive: true });
    const tmp = `${full}.${process.pid}.tmp`;
    await writeFile(tmp, body);
    await rename(tmp, full);
  }

  async headObject(key: string) {
    try {
      const s = await stat(this.pathOf(key));
      return { size: s.size };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw this.wrap(e);
    }
  }

  async getObject(key: string, maxBytes: number) {
    const head = await this.headObject(key);
    if (!head) return null;
    if (head.size > maxBytes)
      throw new StorageError('permanent', 'object too large');
    try {
      return await readFile(this.pathOf(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw this.wrap(e);
    }
  }

  async putObject(key: string, body: Buffer) {
    const full = this.pathOf(key);
    try {
      await mkdir(dirname(full), { recursive: true });
      // wx: 이미 있으면 실패 → 검증된 최종 파일을 덮어쓰지 않는다
      await writeFile(full, body, { flag: 'wx' });
    } catch (e) {
      throw this.wrap(e);
    }
  }

  async deleteObject(key: string) {
    try {
      await unlink(this.pathOf(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw this.wrap(e);
    }
  }

  createDownloadUrl(key: string, expiresInSeconds: number) {
    const token = this.sign({
      op: 'get',
      key,
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    });
    return Promise.resolve(`${this.publicOrigin}/api/files/private/${token}`);
  }

  openStream(key: string) {
    const full = this.pathOf(key);
    return existsSync(full) ? createReadStream(full) : null;
  }

  private wrap(e: unknown) {
    const code = (e as NodeJS.ErrnoException).code ?? 'UNKNOWN';
    this.logger.warn(`로컬 저장소 오류 ${code}`);
    return new StorageError(
      code === 'EEXIST' ? 'permanent' : 'transient',
      `fs ${code}`,
    );
  }

  /** 정리 작업용 — 루트 경로 (테스트·문서용) */
  static defaultRoot(cwd: string, dir?: string) {
    // 절대 경로면 그대로, 상대 경로면 cwd 기준
    return resolve(cwd, dir ?? 'storage');
  }
}
