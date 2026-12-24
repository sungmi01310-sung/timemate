import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FilePurpose,
  FileStatus,
  Prisma,
  type FileAsset,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import {
  STORAGE_DRIVER,
  StorageError,
  type StorageDriver,
} from './storage.driver.js';
import { processImage } from './image-processor.js';
import { UploadException } from '../../common/exception/upload.exception.js';
import { describeError } from '../../common/util/error-log.util.js';
import { toKstIso } from '../../common/util/kst-time.util.js';
import {
  DOWNLOAD_URL_EXPIRES_SECONDS,
  FILE_PATH_PREFIX,
  FILE_PATH_REGEX,
  PURPOSE_POLICY,
  STAGING_PREFIX,
  UPLOAD_ALLOWED_TYPES,
  UPLOAD_EXTENSIONS,
  UPLOAD_PENDING_LIMIT,
  UPLOAD_RATE_LIMIT,
  UPLOAD_RATE_WINDOW_SECONDS,
  UPLOAD_URL_EXPIRES_DEFAULT,
  type FileRefType,
  type UploadContentType,
} from '../../config/upload.constants.js';
import type { UploadedImageFile } from '../../type/upload.type.js';
import type {
  FileAssetResponse,
  PresignedUploadResponse,
} from '../../domain/response/upload.response.js';

type Tx = Prisma.TransactionClient;

/** 만료 직전에 시작한 업로드가 끝날 시간 — 완료 요청은 URL 만료 후 이 시간까지 받는다 */
const COMPLETE_GRACE_MS = 2 * 60 * 1000;

const READ_ONLY_BOOKING = new Set(['REJECTED', 'CANCELLED']);

export interface CreateUploadInput {
  purpose: FilePurpose;
  fileName: string;
  contentType: string;
  size: number;
  chatRoomId?: number;
}

/**
 * 파일 업로드 (STEP 16)
 *
 * 흐름: ① 업로드 URL 발급(PENDING) → ② 클라이언트가 staging/ 에 직접 업로드 → ③ 완료 요청
 *      → ④ 서버가 객체를 내려받아 검증·재인코딩 → ⑤ 서버가 만든 결과만 최종 경로에 저장(VERIFIED)
 *
 * - URL 발급은 업로드 성공이 아니다. VERIFIED 가 된 파일만 화면·다른 기능에서 쓸 수 있다.
 * - 클라이언트는 최종 경로에 쓸 수 없다. 서명 URL 을 재사용해 staging 을 바꿔치기해도 이미 검증·재저장한 최종 파일에는 영향이 없다.
 * - 회원 ID 는 항상 JWT 에서 받는다. 남의 파일은 존재 여부도 알려주지 않는다(404).
 */
@Injectable()
export class UploadService {
  private readonly logger = new Logger('Upload');
  private readonly uploadTtl: number;
  private readonly publicOrigin: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Inject(STORAGE_DRIVER) readonly driver: StorageDriver,
    config: ConfigService,
  ) {
    const ttl = Number(
      config.get('UPLOAD_URL_EXPIRES_IN', UPLOAD_URL_EXPIRES_DEFAULT),
    );
    this.uploadTtl = Number.isFinite(ttl)
      ? Math.min(Math.max(ttl, 60), 900)
      : UPLOAD_URL_EXPIRES_DEFAULT;
    this.publicOrigin = (config.get<string>('PUBLIC_API_ORIGIN') ?? '').replace(
      /\/$/,
      '',
    );
  }

  static pathOf(publicId: string) {
    return `${FILE_PATH_PREFIX}${publicId}`;
  }

  static publicIdOf(path: string | null | undefined) {
    return path ? (FILE_PATH_REGEX.exec(path)?.[1] ?? null) : null;
  }

  // ───────────────────────── ① 업로드 URL 발급 ─────────────────────────

  async createUpload(
    memberId: number,
    input: CreateUploadInput,
  ): Promise<PresignedUploadResponse> {
    const policy = PURPOSE_POLICY[input.purpose];
    const contentType = input.contentType.toLowerCase() as UploadContentType;
    if (!(UPLOAD_ALLOWED_TYPES as readonly string[]).includes(contentType)) {
      throw new UploadException(
        'UNSUPPORTED_FILE_TYPE',
        'JPG, PNG, WEBP 이미지만 올릴 수 있어요.',
      );
    }
    const originalName = UploadService.cleanName(input.fileName);
    const ext = originalName.split('.').pop()?.toLowerCase() ?? '';
    if (!UPLOAD_EXTENSIONS[contentType].includes(ext)) {
      throw new UploadException(
        'UNSUPPORTED_FILE_TYPE',
        '파일 확장자와 형식이 맞지 않아요. JPG, PNG, WEBP 이미지만 올릴 수 있어요.',
      );
    }
    if (input.size > policy.maxBytes) {
      throw new UploadException(
        'FILE_TOO_LARGE',
        `이미지는 ${policy.maxBytes / 1024 / 1024}MB 이하만 올릴 수 있어요.`,
      );
    }

    let chatRoomId: number | null = null;
    if (input.purpose === FilePurpose.CHAT) {
      if (!input.chatRoomId)
        throw new UploadException(
          'INVALID_UPLOAD_REQUEST',
          '채팅방 정보가 필요해요.',
        );
      await this.assertChatWritable(input.chatRoomId, memberId);
      chatRoomId = input.chatRoomId;
    } else if (input.chatRoomId) {
      throw new UploadException(
        'INVALID_UPLOAD_REQUEST',
        '채팅 이미지가 아닌데 채팅방 정보가 들어 있어요.',
      );
    }

    if (
      (await this.redis.increment(
        `upload:rate:${memberId}`,
        UPLOAD_RATE_WINDOW_SECONDS,
      )) > UPLOAD_RATE_LIMIT
    ) {
      throw new UploadException(
        'TOO_MANY_UPLOADS',
        '이미지를 너무 자주 올리고 있어요. 잠시 후 다시 시도해 주세요.',
      );
    }
    const pending = await this.prisma.fileAsset.count({
      where: {
        ownerId: memberId,
        status: { in: [FileStatus.PENDING, FileStatus.UPLOADED] },
      },
    });
    if (pending >= UPLOAD_PENDING_LIMIT) {
      throw new UploadException(
        'TOO_MANY_UPLOADS',
        '완료되지 않은 업로드가 너무 많아요. 잠시 후 다시 시도해 주세요.',
      );
    }

    const publicId = randomUUID();
    const stagingKey = `${STAGING_PREFIX}/${input.purpose.toLowerCase()}/${publicId}`;
    const expiresAt = new Date(Date.now() + this.uploadTtl * 1000);
    const row = await this.prisma.fileAsset.create({
      data: {
        publicId,
        ownerId: memberId,
        purpose: input.purpose,
        driver: this.driver.name,
        bucket: this.driver.bucket,
        stagingKey,
        originalName,
        declaredType: contentType,
        declaredSize: input.size,
        chatRoomId,
        expiresAt,
      },
    });

    try {
      const upload = await this.driver.createUploadTarget(
        stagingKey,
        contentType,
        policy.maxBytes,
        this.uploadTtl,
      );
      return {
        fileId: publicId,
        purpose: input.purpose,
        upload,
        maxBytes: policy.maxBytes,
        expiresAt: toKstIso(expiresAt),
      };
    } catch (e) {
      await this.prisma.fileAsset.update({
        where: { id: row.id },
        data: {
          status: FileStatus.FAILED,
          failReason: 'PRESIGN_FAILED',
          purgedAt: new Date(),
        },
      });
      throw this.storageUnavailable(e);
    }
  }

  // ───────────────────────── ③~⑤ 완료·검증 ─────────────────────────

  async complete(
    memberId: number,
    publicId: string,
  ): Promise<FileAssetResponse> {
    const row = await this.ownRow(memberId, publicId);
    if (row.status === FileStatus.VERIFIED) return this.toResponse(row); // 같은 완료 요청 재전송 → 같은 결과
    this.assertNotFinal(row);
    if (row.status === FileStatus.UPLOADED) {
      throw new UploadException(
        'UPLOAD_IN_PROGRESS',
        '이미지를 확인하고 있어요. 잠시 후 다시 확인해 주세요.',
      );
    }
    if (row.expiresAt.getTime() + COMPLETE_GRACE_MS < Date.now()) {
      await this.fail(row, 'EXPIRED');
      throw new UploadException(
        'UPLOAD_EXPIRED',
        '업로드 시간이 지났어요. 이미지를 다시 선택해 주세요.',
      );
    }

    // PENDING → UPLOADED 를 한 요청만 가져간다 (동시에 두 번 완료 요청이 와도 검증은 한 번)
    const { count } = await this.prisma.fileAsset.updateMany({
      where: { id: row.id, status: FileStatus.PENDING },
      data: { status: FileStatus.UPLOADED },
    });
    if (count === 0) return this.complete(memberId, publicId);

    const policy = PURPOSE_POLICY[row.purpose];
    let objectKey: string | null = null;
    try {
      const head = await this.driver.headObject(row.stagingKey);
      if (!head) {
        await this.prisma.fileAsset.updateMany({
          where: { id: row.id, status: FileStatus.UPLOADED },
          data: { status: FileStatus.PENDING },
        });
        throw new UploadException(
          'UPLOAD_NOT_FOUND',
          '업로드된 파일을 찾지 못했어요. 다시 업로드해 주세요.',
        );
      }
      if (head.size > policy.maxBytes) {
        await this.fail(row, 'TOO_LARGE');
        throw new UploadException(
          'FILE_TOO_LARGE',
          `이미지는 ${policy.maxBytes / 1024 / 1024}MB 이하만 올릴 수 있어요.`,
        );
      }
      const original = await this.driver.getObject(
        row.stagingKey,
        policy.maxBytes,
      );
      if (!original) {
        await this.prisma.fileAsset.updateMany({
          where: { id: row.id, status: FileStatus.UPLOADED },
          data: { status: FileStatus.PENDING },
        });
        throw new UploadException(
          'UPLOAD_NOT_FOUND',
          '업로드된 파일을 찾지 못했어요. 다시 업로드해 주세요.',
        );
      }

      let processed;
      try {
        processed = await processImage(original, policy.maxEdge);
      } catch (e) {
        await this.fail(
          row,
          e instanceof UploadException ? e.code : 'INVALID_IMAGE',
        );
        throw e;
      }

      // 최종 경로를 먼저 기록 → 저장 후 DB 반영 전에 서버가 멈춰도 정리 작업이 이 객체를 찾아 지울 수 있다
      objectKey = this.finalKey(row.purpose, row.publicId);
      await this.prisma.fileAsset.update({
        where: { id: row.id },
        data: { objectKey },
      });
      await this.driver.putObject(
        objectKey,
        processed.data,
        'image/webp',
        processed.sha256,
      );
      const verified = await this.prisma.fileAsset.update({
        where: { id: row.id },
        data: {
          status: FileStatus.VERIFIED,
          mimeType: 'image/webp',
          size: processed.data.length,
          width: processed.width,
          height: processed.height,
          checksum: processed.sha256,
          verifiedAt: new Date(),
        },
      });
      await this.deleteQuietly(row.stagingKey);
      return this.toResponse(verified);
    } catch (e) {
      if (e instanceof UploadException) throw e;
      // 저장소·DB 일시 오류 → 다시 완료 요청할 수 있게 PENDING 으로 되돌린다 (최종 객체를 썼다면 지운다)
      if (objectKey) await this.deleteQuietly(objectKey);
      await this.prisma.fileAsset
        .updateMany({
          where: { id: row.id, status: FileStatus.UPLOADED },
          data: { status: FileStatus.PENDING, objectKey: null },
        })
        .catch(() => undefined);
      throw this.storageUnavailable(e);
    }
  }

  // ───────────────────────── 조회·삭제 ─────────────────────────

  /** 내 파일, 또는 내가 참여한 채팅방에 보내진 채팅 이미지 */
  async get(memberId: number, publicId: string): Promise<FileAssetResponse> {
    const row = await this.prisma.fileAsset.findUnique({ where: { publicId } });
    if (!row || row.status === FileStatus.DELETED) throw this.notFound();
    if (row.ownerId !== memberId) {
      const shared =
        row.purpose === FilePurpose.CHAT &&
        row.status === FileStatus.VERIFIED &&
        row.chatRoomId !== null &&
        row.refType !== null &&
        (await this.prisma.chatParticipant.count({
          where: { roomId: row.chatRoomId, memberId },
        })) > 0;
      if (!shared) throw this.notFound();
    }
    return this.toResponse(row);
  }

  /** 아직 어디에도 쓰이지 않은 내 파일만 삭제 (사용 중이면 해당 기능에서 이미지를 빼야 한다) */
  async remove(memberId: number, publicId: string) {
    const row = await this.ownRow(memberId, publicId);
    if (row.status === FileStatus.DELETED) return { id: publicId };
    if (row.refType || (await this.findUsage(row)).length) {
      throw new UploadException(
        'FILE_IN_USE',
        '사용 중인 이미지라 삭제할 수 없어요.',
      );
    }
    const { count } = await this.prisma.fileAsset.updateMany({
      where: { id: row.id, refType: null, status: { not: FileStatus.DELETED } },
      data: { status: FileStatus.DELETED, deletedAt: new Date() },
    });
    if (count) await this.purge(row);
    return { id: publicId };
  }

  // ───────────────────────── 다른 기능에서 쓰는 도우미 ─────────────────────────

  /**
   * 검증된 내 파일을 사용처에 연결 — 연결된 파일은 다른 곳에 다시 쓸 수 없다 (조건부 UPDATE 로 동시 요청도 한 곳만 성공)
   * @returns DB 에 저장할 경로 (/api/files/{publicId})
   */
  async claim(
    memberId: number,
    publicId: string,
    purposes: readonly FilePurpose[],
    refType: FileRefType,
    refId: number | null,
    tx?: Tx,
  ) {
    const db = tx ?? this.prisma;
    const { count } = await db.fileAsset.updateMany({
      where: {
        publicId,
        ownerId: memberId,
        purpose: { in: [...purposes] },
        status: FileStatus.VERIFIED,
        refType: null,
      },
      data: { refType, refId },
    });
    if (count === 0) {
      const row = await db.fileAsset.findUnique({ where: { publicId } });
      if (!row || row.ownerId !== memberId || row.status === FileStatus.DELETED)
        throw this.notFound();
      if (row.status !== FileStatus.VERIFIED)
        throw new UploadException(
          'FILE_NOT_USABLE',
          '아직 확인이 끝나지 않은 이미지예요. 업로드를 완료해 주세요.',
        );
      if (!purposes.includes(row.purpose))
        throw new UploadException(
          'FILE_NOT_USABLE',
          '이 화면에서 쓸 수 없는 이미지예요.',
        );
      throw new UploadException(
        'FILE_IN_USE',
        '이미 다른 곳에 사용한 이미지예요. 새로 올려 주세요.',
      );
    }
    const row = await db.fileAsset.findUniqueOrThrow({
      where: { publicId },
      select: { id: true },
    });
    return { id: row.id, path: UploadService.pathOf(publicId) };
  }

  /** 사용처 연결 해제 (사용처 저장이 실패했을 때) — 연결이 풀린 파일은 정리 작업이 하루 뒤 지운다 */
  async unclaim(publicId: string) {
    await this.prisma.fileAsset
      .updateMany({ where: { publicId }, data: { refType: null, refId: null } })
      .catch(() => undefined);
  }

  /** 사용처 id 기록 (연결 후 사용처 행이 만들어진 경우) */
  async setRef(fileId: number, refId: number, tx?: Tx) {
    await (tx ?? this.prisma).fileAsset.update({
      where: { id: fileId },
      data: { refId },
    });
  }

  /**
   * 기존 multipart 업로드 API(하위 호환)용 — 서버가 받은 파일을 같은 규칙으로 검증·재인코딩해 바로 VERIFIED 로 저장
   * (예전처럼 원본을 그대로 저장하지 않는다)
   */
  async storeDirect(
    memberId: number,
    purpose: FilePurpose,
    file: UploadedImageFile | undefined,
    refType: FileRefType | null,
    refId: number | null,
  ) {
    const policy = PURPOSE_POLICY[purpose];
    if (!file?.buffer?.length)
      throw new UploadException(
        'INVALID_UPLOAD_REQUEST',
        '업로드할 이미지 파일(image)을 선택해 주세요.',
      );
    if (file.size > policy.maxBytes)
      throw new UploadException(
        'FILE_TOO_LARGE',
        `이미지는 ${policy.maxBytes / 1024 / 1024}MB 이하만 올릴 수 있어요.`,
      );
    const processed = await processImage(file.buffer, policy.maxEdge);
    const publicId = randomUUID();
    const objectKey = this.finalKey(purpose, publicId);
    const row = await this.prisma.fileAsset.create({
      data: {
        publicId,
        ownerId: memberId,
        purpose,
        status: FileStatus.UPLOADED,
        driver: this.driver.name,
        bucket: this.driver.bucket,
        stagingKey: objectKey,
        objectKey,
        originalName: UploadService.cleanName(file.originalname),
        declaredType: file.mimetype.slice(0, 20),
        declaredSize: file.size,
        expiresAt: new Date(),
        refType,
        refId,
      },
    });
    try {
      await this.driver.putObject(
        objectKey,
        processed.data,
        'image/webp',
        processed.sha256,
      );
    } catch (e) {
      await this.prisma.fileAsset.update({
        where: { id: row.id },
        data: {
          status: FileStatus.FAILED,
          failReason: 'STORAGE',
          refType: null,
        },
      });
      throw this.storageUnavailable(e);
    }
    await this.prisma.fileAsset.update({
      where: { id: row.id },
      data: {
        status: FileStatus.VERIFIED,
        mimeType: 'image/webp',
        size: processed.data.length,
        width: processed.width,
        height: processed.height,
        checksum: processed.sha256,
        verifiedAt: new Date(),
      },
    });
    return { id: row.id, publicId, path: UploadService.pathOf(publicId) };
  }

  /**
   * 사용처에서 빠진 파일 삭제 (이미지 교체·삭제 후 호출) — 다른 곳에서 여전히 쓰고 있으면 지우지 않는다.
   * DB 는 먼저 DELETED 로 바꾸고, 저장소 삭제가 실패하면 purgedAt 이 비어 있어 정리 작업이 다시 시도한다.
   */
  async releasePath(path: string | null | undefined) {
    const publicId = UploadService.publicIdOf(path);
    if (!publicId) return;
    const row = await this.prisma.fileAsset.findUnique({ where: { publicId } });
    if (!row || row.status === FileStatus.DELETED) return;
    if ((await this.findUsage(row)).length) {
      this.logger.warn(
        `삭제 요청된 파일이 아직 사용 중이라 남겨 둠 file=${publicId}`,
      );
      return;
    }
    const { count } = await this.prisma.fileAsset.updateMany({
      where: { id: row.id, status: { not: FileStatus.DELETED } },
      data: {
        status: FileStatus.DELETED,
        deletedAt: new Date(),
        refType: null,
        refId: null,
      },
    });
    if (count) await this.purge(row);
  }

  /**
   * 이 파일을 실제로 참조하는 곳 (refType 이 비어 있어도 확인) — 삭제 전 안전장치
   * 경로 문자열로 저장하는 기존 칼럼(프로필·재능·게시글·모임·챌린지)과 채팅 첨부를 모두 본다.
   */
  async findUsage(row: Pick<FileAsset, 'id' | 'publicId'>) {
    const path = UploadService.pathOf(row.publicId);
    const [member, talent, postImage, group, challenge, checkIn, message] =
      await Promise.all([
        this.prisma.member.count({ where: { memberProfile: path } }),
        this.prisma.talent.count({ where: { imageUrl: path } }),
        this.prisma.postImage.count({ where: { path } }),
        this.prisma.studyGroup.count({ where: { imageUrl: path } }),
        this.prisma.challenge.count({ where: { imageUrl: path } }),
        this.prisma.challengeCheckIn.count({ where: { imageUrl: path } }),
        this.prisma.chatMessage.count({ where: { attachmentId: row.id } }),
      ]);
    const used: string[] = [];
    if (member) used.push('member');
    if (talent) used.push('talent');
    if (postImage) used.push('postImage');
    if (group) used.push('group');
    if (challenge) used.push('challenge');
    if (checkIn) used.push('checkIn');
    if (message) used.push('chatMessage');
    return used;
  }

  /** 저장소 객체 삭제 후 purgedAt 기록 — 실패하면 다음 정리 주기에 다시 */
  async purge(row: Pick<FileAsset, 'id' | 'stagingKey' | 'objectKey'>) {
    try {
      await this.driver.deleteObject(row.stagingKey);
      if (row.objectKey && row.objectKey !== row.stagingKey)
        await this.driver.deleteObject(row.objectKey);
      await this.prisma.fileAsset.update({
        where: { id: row.id },
        data: { purgedAt: new Date() },
      });
      return true;
    } catch (e) {
      this.logger.warn(
        `저장소 객체 삭제 실패 — 정리 작업이 다시 시도 file=${row.id}: ${describeError(e).split('\n')[0]}`,
      );
      return false;
    }
  }

  // ───────────────────────── 공개·비공개 조회 ─────────────────────────

  /** 공개 이미지 (프로필·재능·커뮤니티) 조회용 — 검증 완료·미삭제만 */
  async findPublic(publicId: string) {
    const row = await this.prisma.fileAsset.findUnique({ where: { publicId } });
    if (
      !row ||
      row.status !== FileStatus.VERIFIED ||
      !row.objectKey ||
      !PURPOSE_POLICY[row.purpose].public
    )
      return null;
    return row;
  }

  /** 응답용 URL — 공개 이미지는 고정 경로, 채팅 이미지는 짧게 유효한 서명 URL */
  async toResponse(row: FileAsset): Promise<FileAssetResponse> {
    let url: string | null = null;
    let urlExpiresAt: string | null = null;
    if (row.status === FileStatus.VERIFIED && row.objectKey) {
      if (PURPOSE_POLICY[row.purpose].public) {
        url = `${this.publicOrigin}${UploadService.pathOf(row.publicId)}`;
      } else {
        url = await this.signedUrl(row.objectKey);
        urlExpiresAt = toKstIso(
          new Date(Date.now() + DOWNLOAD_URL_EXPIRES_SECONDS * 1000),
        );
      }
    }
    return {
      id: row.publicId,
      purpose: row.purpose,
      status: row.status,
      url,
      urlExpiresAt,
      mimeType: row.mimeType,
      size: row.size,
      width: row.width,
      height: row.height,
      inUse: row.refType !== null,
      createdAt: toKstIso(row.createdAt),
    };
  }

  async signedUrl(objectKey: string) {
    try {
      return await this.driver.createDownloadUrl(
        objectKey,
        DOWNLOAD_URL_EXPIRES_SECONDS,
      );
    } catch (e) {
      throw this.storageUnavailable(e);
    }
  }

  // ───────────────────────── 내부 ─────────────────────────

  private async ownRow(memberId: number, publicId: string) {
    const row = await this.prisma.fileAsset.findUnique({ where: { publicId } });
    if (!row || row.ownerId !== memberId) throw this.notFound();
    return row;
  }

  private assertNotFinal(row: FileAsset) {
    if (row.status === FileStatus.DELETED) throw this.notFound();
    if (row.status === FileStatus.FAILED) {
      throw new UploadException(
        row.failReason === 'EXPIRED' ? 'UPLOAD_EXPIRED' : 'FILE_NOT_USABLE',
        row.failReason === 'EXPIRED'
          ? '업로드 시간이 지났어요. 이미지를 다시 선택해 주세요.'
          : '확인에 실패한 이미지예요. 다른 이미지를 올려 주세요.',
      );
    }
  }

  private async assertChatWritable(roomId: number, memberId: number) {
    const p = await this.prisma.chatParticipant.findUnique({
      where: { roomId_memberId: { roomId, memberId } },
      select: { room: { select: { booking: { select: { status: true } } } } },
    });
    if (!p) throw this.notFound('채팅방을 찾을 수 없어요.');
    if (READ_ONLY_BOOKING.has(p.room.booking.status)) {
      throw new UploadException(
        'INVALID_UPLOAD_REQUEST',
        '종료된 거래의 채팅방이라 이미지를 보낼 수 없어요.',
      );
    }
  }

  private async fail(row: FileAsset, reason: string) {
    await this.prisma.fileAsset.updateMany({
      where: {
        id: row.id,
        status: { in: [FileStatus.PENDING, FileStatus.UPLOADED] },
      },
      data: { status: FileStatus.FAILED, failReason: reason.slice(0, 40) },
    });
    if (await this.deleteQuietly(row.stagingKey)) {
      await this.prisma.fileAsset
        .update({ where: { id: row.id }, data: { purgedAt: new Date() } })
        .catch(() => undefined);
    }
  }

  private async deleteQuietly(key: string) {
    try {
      await this.driver.deleteObject(key);
      return true;
    } catch {
      return false; // 정리 작업·S3 Lifecycle 이 다시 지운다
    }
  }

  private finalKey(purpose: FilePurpose, publicId: string) {
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    return `${PURPOSE_POLICY[purpose].prefix}/${yyyy}/${mm}/${publicId}.webp`;
  }

  private notFound(message = '파일을 찾을 수 없어요.') {
    return new UploadException('FILE_NOT_FOUND', message);
  }

  private storageUnavailable(e: unknown) {
    if (e instanceof UploadException) return e;
    if (!(e instanceof StorageError))
      this.logger.warn(`업로드 처리 오류: ${describeError(e).split('\n')[0]}`);
    else if (e.kind === 'permanent')
      this.logger.error(
        `저장소 설정·권한 오류 — 운영자 확인 필요: ${e.detail}`,
      );
    return new UploadException(
      'STORAGE_UNAVAILABLE',
      '이미지 저장소에 잠시 문제가 있어요. 잠시 후 다시 시도해 주세요.',
    );
  }

  /** 표시용 파일명 정리 — 경로·제어문자 제거, 100자 제한 (저장 경로에는 쓰지 않는다) */
  static cleanName(name: string | undefined) {
    const base = (name ?? 'image').split(/[\\/]/).pop() ?? 'image';
    // 제어문자(0x00~0x1f, 0x7f)와 파일명에 쓸 수 없는 문자 제거
    const cleaned = Array.from(base)
      .filter(
        (ch) =>
          ch.charCodeAt(0) > 0x1f &&
          ch.charCodeAt(0) !== 0x7f &&
          !'<>:"|?*'.includes(ch),
      )
      .join('')
      .trim()
      .slice(-100);
    return cleaned || 'image';
  }
}
