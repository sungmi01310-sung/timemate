import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { TalentImageStorage, detectImageType } from '../talent/talent-image.storage.js';
import type { UploadedImageFile } from '../../type/upload.type.js';
import { PROFILE_IMAGE_DIR, PROFILE_IMAGE_MAX_BYTES } from '../../config/member.constants.js';

const PUBLIC_PREFIX = `/uploads/${PROFILE_IMAGE_DIR}/`;
const SAFE_FILE_NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

/**
 * 프로필 이미지 로컬 저장소 (backend/uploads/profiles)
 * CommunityImageStorage 와 같은 방식 — TalentImageStorage 의 저장 위치·형식 판별(매직 바이트)을 재사용하고 하위 폴더만 나눈다.
 * DB(memberProfile)에는 "/uploads/profiles/{uuid}.ext" 상대 경로만 저장한다.
 */
@Injectable()
export class ProfileImageStorage {
  private readonly logger = new Logger(ProfileImageStorage.name);

  constructor(private readonly base: TalentImageStorage) {}

  async save(file: UploadedImageFile | undefined): Promise<string> {
    if (!file?.buffer?.length) throw new BadRequestException('업로드할 이미지 파일(image)을 선택해 주세요.');
    if (file.size > PROFILE_IMAGE_MAX_BYTES) throw new BadRequestException('이미지는 5MB 이하만 업로드할 수 있어요.');
    const ext = detectImageType(file.buffer);
    if (!ext) throw new BadRequestException('JPG, PNG, WEBP 이미지만 업로드할 수 있어요.');

    const dir = join(this.base.rootDir, PROFILE_IMAGE_DIR);
    await mkdir(dir, { recursive: true });
    const fileName = `${randomUUID()}.${ext}`;
    await writeFile(join(dir, fileName), file.buffer, { flag: 'wx' });
    return `${PUBLIC_PREFIX}${fileName}`;
  }

  /** 우리가 저장한 프로필 파일일 때만 삭제 (실패해도 요청은 성공, 로그만) */
  async remove(storedPath: string | null | undefined) {
    if (!storedPath?.startsWith(PUBLIC_PREFIX)) return;
    const fileName = storedPath.slice(PUBLIC_PREFIX.length);
    if (!SAFE_FILE_NAME.test(fileName)) return;
    try {
      await unlink(join(this.base.rootDir, PROFILE_IMAGE_DIR, fileName));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.logger.warn(`프로필 이미지 삭제 실패: ${fileName}`);
    }
  }
}
