import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  StorageError,
  type StorageDriver,
  type UploadTarget,
} from './storage.driver.js';

export interface S3DriverOptions {
  region: string;
  bucket: string;
  /** MinIO 등 S3 호환 저장소 테스트용 (AWS 에서는 비워 둔다) */
  endpoint?: string;
  forcePathStyle?: boolean;
}

/** 재시도해도 소용없는 오류 — 권한·인증 정보·버킷 설정 */
const PERMANENT = new Set([
  'AccessDenied',
  'InvalidAccessKeyId',
  'SignatureDoesNotMatch',
  'NoSuchBucket',
  'AllAccessDisabled',
  'CredentialsProviderError',
  'ExpiredToken',
  'InvalidToken',
  'PermanentRedirect',
  'AuthorizationHeaderMalformed',
]);

/**
 * AWS S3 드라이버 (AWS SDK for JavaScript v3)
 *
 * - 인증 정보는 코드·.env.example 에 넣지 않는다. SDK 기본 체인(환경변수 → 공유 설정 파일 → EC2 IAM Role)을 그대로 쓴다.
 * - 버킷은 비공개(Block Public Access 유지). 공개 이미지도 서버가 짧은 서명 URL 로 넘겨준다.
 * - 클라이언트 업로드는 Presigned POST: key·Content-Type 고정, content-length-range 로 용량 제한 (PUT 서명 URL 은 크기를 제한할 수 없다)
 * - SDK 재시도는 최대 3회(일시 오류만), 연결 3초·요청 10초 시간 제한 → 무한 대기·무한 재시도 없음
 */
export class S3StorageDriver implements StorageDriver {
  readonly name = 's3' as const;
  readonly bucket: string;
  private readonly client: S3Client;
  private readonly logger = new Logger('S3Storage');

  constructor(opts: S3DriverOptions) {
    this.bucket = opts.bucket;
    this.client = new S3Client({
      region: opts.region,
      endpoint: opts.endpoint || undefined,
      forcePathStyle: opts.forcePathStyle ?? false,
      maxAttempts: 3,
      requestHandler: {
        connectionTimeout: 3000,
        requestTimeout: 10_000,
        throwOnRequestTimeout: true,
      },
    });
  }

  async createUploadTarget(
    key: string,
    contentType: string,
    maxBytes: number,
    expiresInSeconds: number,
  ): Promise<UploadTarget> {
    try {
      const { url, fields } = await createPresignedPost(this.client, {
        Bucket: this.bucket,
        Key: key,
        Conditions: [
          ['content-length-range', 1, maxBytes],
          ['eq', '$Content-Type', contentType],
        ],
        Fields: { 'Content-Type': contentType },
        Expires: expiresInSeconds,
      });
      return { method: 'POST', url, fields };
    } catch (e) {
      throw this.wrap(e, 'presign');
    }
  }

  async headObject(key: string) {
    try {
      const r = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return { size: r.ContentLength ?? 0 };
    } catch (e) {
      if (this.isNotFound(e)) return null;
      throw this.wrap(e, 'head');
    }
  }

  async getObject(key: string, maxBytes: number) {
    try {
      const r = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if ((r.ContentLength ?? 0) > maxBytes) {
        r.Body?.transformToWebStream()
          .cancel()
          .catch(() => undefined);
        throw new StorageError('permanent', 'object too large');
      }
      const bytes = await r.Body?.transformToByteArray();
      return bytes ? Buffer.from(bytes) : null;
    } catch (e) {
      if (e instanceof StorageError) throw e;
      if (this.isNotFound(e)) return null;
      throw this.wrap(e, 'get');
    }
  }

  async putObject(
    key: string,
    body: Buffer,
    contentType: string,
    sha256Hex: string,
  ) {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: 'private, max-age=31536000, immutable',
          // 전송 중 손상 확인 — S3 가 받은 내용의 SHA-256 이 다르면 저장하지 않는다
          ChecksumSHA256: Buffer.from(sha256Hex, 'hex').toString('base64'),
          // 같은 key 가 이미 있으면 덮어쓰지 않음 (S3 조건부 쓰기)
          IfNoneMatch: '*',
        }),
      );
    } catch (e) {
      throw this.wrap(e, 'put');
    }
  }

  async deleteObject(key: string) {
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      );
    } catch (e) {
      if (this.isNotFound(e)) return;
      throw this.wrap(e, 'delete');
    }
  }

  async createDownloadUrl(key: string, expiresInSeconds: number) {
    try {
      return await getSignedUrl(
        this.client,
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ResponseContentDisposition: 'inline',
          ResponseContentType: 'image/webp',
        }),
        { expiresIn: expiresInSeconds },
      );
    } catch (e) {
      throw this.wrap(e, 'sign');
    }
  }

  private isNotFound(e: unknown) {
    const name = (e as { name?: string }).name;
    const status = (e as S3ServiceException).$metadata?.httpStatusCode;
    return name === 'NotFound' || name === 'NoSuchKey' || status === 404;
  }

  /** 로그에는 오류 이름·상태 코드만 (요청 서명·키·버킷 이름 없음) */
  private wrap(e: unknown, op: string) {
    const name = (e as { name?: string }).name ?? 'Error';
    const status = (e as S3ServiceException).$metadata?.httpStatusCode;
    const kind =
      PERMANENT.has(name) || status === 403 ? 'permanent' : 'transient';
    this.logger.warn(
      `S3 ${op} 실패: ${name}${status ? ` (${status})` : ''} → ${kind}`,
    );
    return new StorageError(kind, `${op} ${name}`);
  }

  static sha256(buf: Buffer) {
    return createHash('sha256').update(buf).digest('hex');
  }
}
