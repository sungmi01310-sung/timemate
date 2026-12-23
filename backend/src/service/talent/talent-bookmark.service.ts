import { Prisma } from '@prisma/client';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  PUBLIC_TALENT_WHERE,
  TALENT_SUMMARY_INCLUDE,
} from '../../repository/talent/talent.repository.js';
import { TalentService } from './talent.service.js';
import { toKstIso } from '../../common/util/kst-time.util.js';
import { POST_PAGE_SIZE } from '../../config/community.constants.js';
import type { MyActivityQuery } from '../../domain/dto/community.dto.js';
import type { SavedTalentPageResponse } from '../../domain/response/talent.response.js';

/**
 * 재능 저장(관심 재능) — STEP 10
 * - 회원 ID 는 토큰에서만 받는다
 * - 공개 중인 남의 재능만 저장할 수 있고, 목록에는 지금 공개 중인 재능만 보인다
 *   (비공개로 바뀐 재능의 저장 기록은 남겨 두었다가 다시 공개되면 그대로 보인다)
 */
@Injectable()
export class TalentBookmarkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly talentService: TalentService,
  ) {}

  async add(memberId: number, talentId: number) {
    const talent = await this.prisma.talent.findFirst({
      where: { id: talentId, ...PUBLIC_TALENT_WHERE },
      select: { providerId: true },
    });
    if (!talent) throw new NotFoundException('재능을 찾을 수 없어요.');
    if (talent.providerId === memberId)
      throw new BadRequestException('내 재능은 저장할 수 없어요.');
    // 동시에 여러 번 눌러도(더블 클릭) 500 이 아니라 '저장됨'으로 끝나도록 — UNIQUE 위반(P2002)은 이미 저장된 것
    // (upsert 는 MySQL 에서 원자적이지 않아 동시 요청 시 P2002 가 그대로 올라왔다)
    try {
      await this.prisma.talentBookmark.create({ data: { memberId, talentId } });
    } catch (e) {
      if (!(
        e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'
      ))
        throw e;
    }
    return { talentId, bookmarked: true };
  }

  async remove(memberId: number, talentId: number) {
    await this.prisma.talentBookmark.deleteMany({
      where: { memberId, talentId },
    });
    return { talentId, bookmarked: false };
  }

  /** 하트 표시용 — 저장한 공개 재능 id 전체 (최대 500) */
  async ids(memberId: number) {
    const rows = await this.prisma.talentBookmark.findMany({
      where: { memberId, talent: PUBLIC_TALENT_WHERE },
      orderBy: { id: 'desc' },
      take: 500,
      select: { talentId: true },
    });
    return { ids: rows.map((r) => r.talentId) };
  }

  async list(
    memberId: number,
    query: MyActivityQuery,
  ): Promise<SavedTalentPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? POST_PAGE_SIZE;
    const where = { memberId, talent: PUBLIC_TALENT_WHERE };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.talentBookmark.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { talent: { include: TALENT_SUMMARY_INCLUDE } },
      }),
      this.prisma.talentBookmark.count({ where }),
    ]);
    return {
      items: rows.map((r) =>
        Object.assign(this.talentService.toSummary(r.talent, memberId), {
          savedAt: toKstIso(r.createdAt),
        }),
      ),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}
