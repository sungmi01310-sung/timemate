import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { TalentImageStorage, detectImageType } from '../talent/talent-image.storage.js';
import type { UploadedImageFile } from '../../type/upload.type.js';
import { COMMUNITY_IMAGE_DIR, COMMUNITY_IMAGE_MAX_BYTES } from '../../config/community.constants.js';

const PUBLIC_PREFIX = `/uploads/${COMMUNITY_IMAGE_DIR}/`;
const SAFE_FILE_NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

/**
 * 커뮤니티 이미지 로컬 저장소 (backend/uploads/community)
 * STEP 6 TalentImageStorage 와 같은 규칙을 쓴다 — 저장 위치(rootDir)·공개 URL 변환·형식 판별을 재사용하고
 * 하위 폴더만 분리한다. (새 라이브러리·외부 저장소 없음)
 */
@Injectable()
export class CommunityImageStorage {
  private readonly logger = new Logger(CommunityImageStorage.name);

  constructor(private readonly base: TalentImageStorage) {}

  async save(file: UploadedImageFile | undefined): Promise<string> {
    if (!file?.buffer?.length) throw new BadRequestException('업로드할 이미지 파일(image)을 선택해 주세요.');
    if (file.size > COMMUNITY_IMAGE_MAX_BYTES) throw new BadRequestException('이미지는 5MB 이하만 업로드할 수 있어요.');
    const ext = detectImageType(file.buffer);
    if (!ext) throw new BadRequestException('JPG, PNG, WEBP 이미지만 업로드할 수 있어요.');

    const dir = join(this.base.rootDir, COMMUNITY_IMAGE_DIR);
    await mkdir(dir, { recursive: true });
    const fileName = `${randomUUID()}.${ext}`;
    await writeFile(join(dir, fileName), file.buffer, { flag: 'wx' });
    return `${PUBLIC_PREFIX}${fileName}`;
  }

  async remove(storedPath: string | null | undefined) {
    if (!storedPath?.startsWith(PUBLIC_PREFIX)) return;
    const fileName = storedPath.slice(PUBLIC_PREFIX.length);
    if (!SAFE_FILE_NAME.test(fileName)) return;
    try {
      await unlink(join(this.base.rootDir, COMMUNITY_IMAGE_DIR, fileName));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.logger.warn(`이미지 삭제 실패: ${fileName}`);
    }
  }

  toPublicUrl(storedPath: string | null) {
    return this.base.toPublicUrl(storedPath);
  }
}
