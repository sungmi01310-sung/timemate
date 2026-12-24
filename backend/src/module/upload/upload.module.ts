import { createHmac } from 'node:crypto';
import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FileController,
  UploadController,
} from '../../controller/upload/upload.controller.js';
import { UploadService } from '../../service/upload/upload.service.js';
import { MediaStorage } from '../../service/upload/media-storage.service.js';
import { UploadCleanupService } from '../../service/upload/upload-cleanup.service.js';
import { LocalStorageDriver } from '../../service/upload/local-storage.driver.js';
import { S3StorageDriver } from '../../service/upload/s3-storage.driver.js';
import {
  STORAGE_DRIVER,
  type StorageDriver,
} from '../../service/upload/storage.driver.js';

/**
 * 저장소 드라이버 선택 — STORAGE_DRIVER=s3 이면 AWS S3, 아니면 로컬 디스크
 * AWS 인증 정보는 SDK 기본 체인(환경변수·공유 설정·EC2 IAM Role)에서 읽는다. 이 코드는 키를 읽거나 기록하지 않는다.
 */
function createDriver(config: ConfigService): StorageDriver {
  const logger = new Logger('StorageDriver');
  const publicOrigin = (config.get<string>('PUBLIC_API_ORIGIN') ?? '').replace(
    /\/$/,
    '',
  );
  if (config.get<string>('STORAGE_DRIVER') === 's3') {
    const bucket = config.get<string>('AWS_S3_BUCKET');
    const region = config.get<string>('AWS_REGION');
    if (!bucket || !region)
      throw new Error(
        'STORAGE_DRIVER=s3 에는 AWS_S3_BUCKET · AWS_REGION 이 필요합니다.',
      );
    logger.log('저장소: S3');
    return new S3StorageDriver({
      bucket,
      region,
      endpoint: config.get<string>('AWS_S3_ENDPOINT') || undefined,
      forcePathStyle: config.get<string>('AWS_S3_FORCE_PATH_STYLE') === 'true',
    });
  }
  if (config.get<string>('NODE_ENV') === 'production') {
    logger.warn(
      '운영 환경에서 로컬 저장소를 쓰고 있습니다 — 서버 여러 대·재배포 시 파일이 공유·보존되지 않습니다.',
    );
  }
  // 로컬 서명 키: 전용 값이 없으면 Access Token 비밀값에서 용도를 분리해 파생 (같은 값을 그대로 재사용하지 않음)
  const secret =
    config.get<string>('UPLOAD_SIGNING_SECRET') ||
    createHmac('sha256', config.getOrThrow<string>('JWT_ACCESS_SECRET'))
      .update('timemate-local-upload-v1')
      .digest('hex');
  logger.log('저장소: 로컬 디스크');
  return new LocalStorageDriver(
    LocalStorageDriver.defaultRoot(
      process.cwd(),
      config.get<string>('LOCAL_STORAGE_DIR'),
    ),
    publicOrigin,
    secret,
  );
}

/** 업로드 (STEP 16) — 프로필·재능·커뮤니티·채팅이 함께 쓰므로 전역 모듈 */
@Global()
@Module({
  controllers: [UploadController, FileController],
  providers: [
    {
      provide: STORAGE_DRIVER,
      useFactory: createDriver,
      inject: [ConfigService],
    },
    UploadService,
    MediaStorage,
    UploadCleanupService,
  ],
  exports: [STORAGE_DRIVER, UploadService, MediaStorage],
})
export class UploadModule {}
