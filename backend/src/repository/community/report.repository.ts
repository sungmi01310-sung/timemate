import { Injectable } from '@nestjs/common';
import type { ReportReason, ReportTargetType } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';

@Injectable()
export class ReportRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 신고 대상의 작성자·삭제 여부 */
  findTarget(type: ReportTargetType, id: number) {
    return type === 'POST'
      ? this.prisma.post.findUnique({ where: { id }, select: { authorId: true, deletedAt: true } })
      : this.prisma.comment.findUnique({ where: { id }, select: { authorId: true, deletedAt: true, post: { select: { deletedAt: true } } } });
  }

  countSince(reporterId: number, since: Date) {
    return this.prisma.communityReport.count({ where: { reporterId, createdAt: { gte: since } } });
  }

  create(reporterId: number, targetType: ReportTargetType, targetId: number, reason: ReportReason, description: string | null) {
    return this.prisma.communityReport.create({ data: { reporterId, targetType, targetId, reason, description } });
  }
}
