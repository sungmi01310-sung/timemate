import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { FileStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { UploadService } from './upload.service.js';
import { UPLOAD_CLEANUP } from '../../config/upload.constants.js';
import { describeError } from '../../common/util/error-log.util.js';

/**
 * 업로드 정리 작업 (10분마다) — 사용 중인 파일은 절대 지우지 않는다.
 *
 * 1. 만료된 PENDING → FAILED (사용자가 업로드 중 이탈) + 임시 객체 삭제
 * 2. UPLOADED 로 오래 멈춘 행 (검증 중 서버 중단) → FAILED + 임시·최종 객체 삭제
 * 3. 검증됐지만 하루 넘게 어디에도 연결되지 않은 파일 → 실제 참조를 한 번 더 확인하고, 없을 때만 DELETED
 * 4. DELETED·FAILED 인데 저장소 객체가 남은 행 (DB 반영 후 S3 삭제 실패 등) → 다시 삭제
 *
 * 모든 변경은 조건부 UPDATE 라 서버 여러 대가 동시에 돌려도 같은 행을 두 번 처리하지 않는다.
 * S3 에서는 staging/ 접두어에만 Lifecycle(1일 만료)을 추가로 건다 — 최종 경로에는 걸지 않는다.
 */
@Injectable()
export class UploadCleanupService {
  private readonly logger = new Logger('UploadCleanup');
  private running = false;
  readonly enabled = process.env.UPLOAD_CLEANUP_ENABLED !== 'false';

  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadService,
  ) {}

  @Interval('upload-cleanup', 10 * 60 * 1000)
  async scheduled() {
    if (!this.enabled || this.running) return;
    this.running = true;
    try {
      await this.run();
    } catch (e) {
      this.logger.warn(
        `정리 작업 중단 (다음 주기에 다시): ${describeError(e).split('\n')[0]}`,
      );
    } finally {
      this.running = false;
    }
  }

  /** 한 번 실행 — 처리 건수 반환 (테스트·운영 확인용) */
  async run(now = new Date()) {
    const result = {
      expired: 0,
      stuck: 0,
      orphaned: 0,
      keptInUse: 0,
      purged: 0,
      purgeFailed: 0,
    };
    const { batch } = UPLOAD_CLEANUP;

    // 1·2. 만료·멈춤 → FAILED
    const stale = await this.prisma.fileAsset.findMany({
      where: {
        OR: [
          {
            status: FileStatus.PENDING,
            expiresAt: {
              lt: new Date(now.getTime() - UPLOAD_CLEANUP.pendingGraceMs),
            },
          },
          {
            status: FileStatus.UPLOADED,
            updatedAt: { lt: new Date(now.getTime() - UPLOAD_CLEANUP.stuckMs) },
          },
        ],
      },
      select: { id: true, status: true },
      take: batch,
    });
    for (const row of stale) {
      const { count } = await this.prisma.fileAsset.updateMany({
        where: { id: row.id, status: row.status },
        data: {
          status: FileStatus.FAILED,
          failReason: row.status === FileStatus.PENDING ? 'EXPIRED' : 'STUCK',
          refType: null,
        },
      });
      if (count)
        result[row.status === FileStatus.PENDING ? 'expired' : 'stuck']++;
    }

    // 3. 연결되지 않은 오래된 파일 — 실제 참조가 있으면 연결 정보만 고치고 남긴다
    const orphans = await this.prisma.fileAsset.findMany({
      where: {
        status: FileStatus.VERIFIED,
        refType: null,
        verifiedAt: { lt: new Date(now.getTime() - UPLOAD_CLEANUP.orphanMs) },
      },
      select: { id: true, publicId: true },
      take: batch,
    });
    for (const row of orphans) {
      const usage = await this.uploads.findUsage(row);
      if (usage.length) {
        await this.prisma.fileAsset.update({
          where: { id: row.id },
          data: { refType: 'IN_USE' },
        });
        result.keptInUse++;
        continue;
      }
      const { count } = await this.prisma.fileAsset.updateMany({
        where: { id: row.id, status: FileStatus.VERIFIED, refType: null },
        data: {
          status: FileStatus.DELETED,
          deletedAt: now,
          failReason: 'ORPHANED',
        },
      });
      if (count) result.orphaned++;
    }

    // 4. 저장소 객체 정리 (재시도 포함)
    const toPurge = await this.prisma.fileAsset.findMany({
      where: {
        status: { in: [FileStatus.DELETED, FileStatus.FAILED] },
        purgedAt: null,
      },
      select: { id: true, stagingKey: true, objectKey: true },
      orderBy: { id: 'asc' },
      take: batch,
    });
    for (const row of toPurge) {
      if (await this.uploads.purge(row)) result.purged++;
      else result.purgeFailed++;
    }

    if (Object.values(result).some((n) => n > 0))
      this.logger.log(`업로드 정리 ${JSON.stringify(result)}`);
    return result;
  }
}
