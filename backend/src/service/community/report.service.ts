import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ReportRepository } from '../../repository/community/report.repository.js';
import type { CreateReportDTO } from '../../domain/dto/report.dto.js';
import type { ReportResultResponse } from '../../domain/response/report.response.js';
import { REPORT_DAILY_LIMIT } from '../../config/community.constants.js';

/**
 * 신고 접수 — MySQL 에 저장만 한다.
 * - 같은 회원이 같은 대상을 두 번 신고할 수 없다 (복합 UNIQUE → 409)
 * - 24시간 REPORT_DAILY_LIMIT 건까지 (MySQL 집계 — Redis 장애와 무관)
 * - 신고 수에 따라 글을 자동으로 숨기거나 삭제하지 않는다 (악의적 신고로 글이 사라지는 것 방지)
 * - 처리(RESOLVED/DISMISSED) API 는 관리자 권한 검증이 준비될 때까지 만들지 않는다.
 */
@Injectable()
export class ReportService {
  constructor(private readonly reportRepository: ReportRepository) {}

  async create(memberId: number, dto: CreateReportDTO): Promise<ReportResultResponse> {
    const target = await this.reportRepository.findTarget(dto.targetType, dto.targetId);
    const postDeleted = target && 'post' in target ? !!target.post.deletedAt : false;
    if (!target || target.deletedAt || postDeleted) throw new NotFoundException('신고할 대상을 찾을 수 없어요.');
    if (target.authorId === memberId) throw new BadRequestException('내가 작성한 글·댓글은 신고할 수 없어요.');

    const since = new Date(Date.now() - 24 * 3600 * 1000);
    if ((await this.reportRepository.countSince(memberId, since)) >= REPORT_DAILY_LIMIT) {
      throw new HttpException('신고는 하루에 최대 10건까지 할 수 있어요.', HttpStatus.TOO_MANY_REQUESTS);
    }
    try {
      const r = await this.reportRepository.create(memberId, dto.targetType, dto.targetId, dto.reason, dto.description ?? null);
      return { id: r.id, status: r.status };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('이미 신고한 대상이에요.');
      throw e;
    }
  }
}
