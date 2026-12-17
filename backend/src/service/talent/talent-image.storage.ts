import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UploadedImageFile } from '../../type/upload.type.js';
import { TALENT_IMAGE_DIR, TALENT_IMAGE_MAX_BYTES } from '../../config/booking.constants.js';

/** DB 에는 "/uploads/talents/파일명" 형태의 상대 경로만 저장한다 */
const PUBLIC_PREFIX = `/uploads/${TALENT_IMAGE_DIR}/`;
const SAFE_FILE_NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

/**
 * 파일 내용의 앞부분(매직 바이트)으로 실제 형식을 판별한다.
 * 확장자·Content-Type 은 클라이언트가 바꿀 수 있으므로 믿지 않는다.
 */
export function detectImageType(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * 재능 이미지 로컬 디스크 저장소 (backend/uploads/talents)
 * - 파일명은 무작위 UUID (원본 파일명 사용 X → 경로 조작·덮어쓰기 방지)
 * - 외부 저장소(S3 등)는 사용하지 않는다.
 */
@Injectable()
export class TalentImageStorage {
  private readonly logger = new Logger(TalentImageStorage.name);
  readonly rootDir: string;
  private readonly publicOrigin: string;

  constructor(config: ConfigService) {
    this.rootDir = resolve(process.cwd(), config.get<string>('UPLOAD_DIR') ?? 'uploads');
    this.publicOrigin = (config.get<string>('PUBLIC_API_ORIGIN') ?? '').replace(/\/$/, '');
  }

  /** 검증 후 저장하고 DB 저장용 상대 경로를 반환 */
  async save(file: UploadedImageFile | undefined): Promise<string> {
    if (!file?.buffer?.length) throw new BadRequestException('업로드할 이미지 파일(image)을 선택해 주세요.');
    if (file.size > TALENT_IMAGE_MAX_BYTES) throw new BadRequestException('이미지는 5MB 이하만 업로드할 수 있어요.');
    const ext = detectImageType(file.buffer);
    if (!ext) throw new BadRequestException('JPG, PNG, WEBP 이미지만 업로드할 수 있어요.');

    const dir = join(this.rootDir, TALENT_IMAGE_DIR);
    await mkdir(dir, { recursive: true });
    const fileName = `${randomUUID()}.${ext}`;
    await writeFile(join(dir, fileName), file.buffer, { flag: 'wx' });
    return `${PUBLIC_PREFIX}${fileName}`;
  }

  /** 우리가 저장한 파일일 때만 삭제 (실패해도 요청은 성공 처리, 로그만 남김) */
  async remove(storedPath: string | null | undefined) {
    if (!storedPath?.startsWith(PUBLIC_PREFIX)) return;
    const fileName = storedPath.slice(PUBLIC_PREFIX.length);
    if (!SAFE_FILE_NAME.test(fileName)) return;
    try {
      await unlink(join(this.rootDir, TALENT_IMAGE_DIR, fileName));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.logger.warn(`이미지 삭제 실패: ${fileName}`);
    }
  }

  /** 응답용 절대 URL */
  toPublicUrl(storedPath: string | null) {
    if (!storedPath) return null;
    return storedPath.startsWith('/') ? `${this.publicOrigin}${storedPath}` : storedPath;
  }
}
