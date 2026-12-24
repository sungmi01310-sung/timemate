import { unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FilePurpose } from '@prisma/client';
import { UploadService } from './upload.service.js';
import type { FileRefType } from '../../config/upload.constants.js';
import type { UploadedImageFile } from '../../type/upload.type.js';

/** STEP 6~10 에 로컬 디스크에 저장한 이미지 경로 — 기존 데이터 호환용 (새로 만들지 않는다) */
const LEGACY_PATH =
  /^\/uploads\/(talents|community|profiles)\/([0-9a-f-]{36}\.(?:jpg|png|webp))$/;

/**
 * 이미지 경로 공통 처리 (STEP 16)
 *
 * 예전에는 재능·커뮤니티·프로필이 각자 저장 클래스를 가지고 같은 코드(폴더 생성·저장·삭제·URL 변환)를 반복했다.
 * 이제 세 기능 모두 이 서비스 하나로 처리한다.
 * - 새 이미지: FileAsset + 저장소 드라이버 (/api/files/{id})
 * - 기존 이미지(/uploads/…): 그대로 보여 주고, 교체·삭제될 때만 디스크에서 지운다
 */
@Injectable()
export class MediaStorage {
  private readonly logger = new Logger('MediaStorage');
  private readonly legacyRoot: string;
  private readonly publicOrigin: string;

  constructor(
    private readonly uploads: UploadService,
    config: ConfigService,
  ) {
    this.legacyRoot = resolve(
      process.cwd(),
      config.get<string>('UPLOAD_DIR') ?? 'uploads',
    );
    this.publicOrigin = (config.get<string>('PUBLIC_API_ORIGIN') ?? '').replace(
      /\/$/,
      '',
    );
  }

  /** 기존 multipart API — 받은 파일을 검증·재인코딩해 저장하고 DB 에 넣을 경로를 돌려준다 */
  async saveDirect(
    memberId: number,
    purpose: FilePurpose,
    file: UploadedImageFile | undefined,
    refType: FileRefType | null = null,
    refId: number | null = null,
  ) {
    return (
      await this.uploads.storeDirect(memberId, purpose, file, refType, refId)
    ).path;
  }

  /** 직접 업로드(Presigned)로 검증된 파일을 사용처에 연결하고 경로를 돌려준다 */
  async claim(
    memberId: number,
    fileId: string,
    purposes: readonly FilePurpose[],
    refType: FileRefType,
    refId: number | null,
  ) {
    return (
      await this.uploads.claim(memberId, fileId, purposes, refType, refId)
    ).path;
  }

  /** 사용처 저장이 실패했을 때 연결 해제 */
  async unclaim(path: string) {
    const id = UploadService.publicIdOf(path);
    if (id) await this.uploads.unclaim(id);
  }

  /** 사용처에서 빠진 이미지 삭제 — 실패해도 요청은 성공 (로그만, 새 파일은 정리 작업이 다시 시도) */
  async remove(path: string | null | undefined) {
    if (!path) return;
    if (UploadService.publicIdOf(path)) {
      await this.uploads
        .releasePath(path)
        .catch(() =>
          this.logger.warn('이미지 삭제 실패 — 정리 작업이 다시 시도'),
        );
      return;
    }
    const legacy = LEGACY_PATH.exec(path);
    if (!legacy) return; // 우리가 저장한 형식이 아니면 건드리지 않는다
    try {
      await unlink(join(this.legacyRoot, legacy[1], legacy[2]));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        this.logger.warn(`기존 이미지 삭제 실패: ${legacy[1]}/${legacy[2]}`);
    }
  }

  /** 응답용 절대 URL (상대 경로만 서버 주소를 붙인다) */
  toPublicUrl(path: string | null | undefined) {
    if (!path) return null;
    return path.startsWith('/') ? `${this.publicOrigin}${path}` : path;
  }
}
