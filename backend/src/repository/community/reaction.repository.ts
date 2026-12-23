import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';
import { POST_SUMMARY_INCLUDE } from './post.repository.js';

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
/** MySQL 교착 상태(1213)·쓰기 충돌 → Prisma P2034 */
const isWriteConflict = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034';

/**
 * 같은 사용자가 같은 대상에 동시에 여러 번 요청할 때(더블 클릭 등) 500 이 나지 않게 한다.
 *  - UNIQUE 위반(P2002) = 이미 반영됨 → 그대로 성공 처리 (멱등)
 *  - 교착 상태(P2034) = InnoDB 가 한 트랜잭션을 되돌림 → 최대 2번 다시 시도 (재시도 시 P2002 로 끝나는 것이 보통)
 */
async function idempotentWrite(run: () => Promise<unknown>) {
  for (let attempt = 0; ; attempt++) {
    try {
      await run();
      return;
    } catch (e) {
      if (isUniqueViolation(e)) return;
      if (isWriteConflict(e) && attempt < 2) continue;
      throw e;
    }
  }
}

/**
 * 좋아요 · 북마크 · 인기 순위 Repository
 *
 * 좋아요 수(likeCount)는 "좋아요 행 생성/삭제"와 같은 트랜잭션에서 증감한다.
 *  - 중복 좋아요는 복합 UNIQUE(postId, memberId)가 DB 에서 막는다 → P2002 면 이미 눌린 상태로 보고 수를 올리지 않는다.
 *  - 취소는 deleteMany 결과가 1 일 때만 감소 → 두 번 취소해도 음수가 되지 않는다. (CHECK likeCount >= 0 도 있음)
 *  - 증감은 Raw SQL: Prisma update 는 @updatedAt 을 바꿔 "수정됨"이 잘못 표시되므로
 */
@Injectable()
export class ReactionRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ───────────── 게시글 좋아요 ─────────────

  async likePost(postId: number, memberId: number) {
    // 이미 좋아요 → 변화 없음 (멱등)
    await idempotentWrite(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.postLike.create({ data: { postId, memberId } });
        await tx.$executeRaw`UPDATE tbl_post SET likeCount = likeCount + 1 WHERE id = ${postId}`;
      }),
    );
    return this.postLikeCount(postId);
  }

  async unlikePost(postId: number, memberId: number) {
    await idempotentWrite(() =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.postLike.deleteMany({
          where: { postId, memberId },
        });
        if (count === 1)
          await tx.$executeRaw`UPDATE tbl_post SET likeCount = likeCount - 1 WHERE id = ${postId} AND likeCount > 0`;
      }),
    );
    return this.postLikeCount(postId);
  }

  private async postLikeCount(postId: number) {
    const row = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { likeCount: true },
    });
    return row?.likeCount ?? 0;
  }

  // ───────────── 댓글 좋아요 ─────────────

  async likeComment(commentId: number, memberId: number) {
    await idempotentWrite(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.commentLike.create({ data: { commentId, memberId } });
        await tx.$executeRaw`UPDATE tbl_comment SET likeCount = likeCount + 1 WHERE id = ${commentId}`;
      }),
    );
    return this.commentLikeCount(commentId);
  }

  async unlikeComment(commentId: number, memberId: number) {
    await idempotentWrite(() =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.commentLike.deleteMany({
          where: { commentId, memberId },
        });
        if (count === 1)
          await tx.$executeRaw`UPDATE tbl_comment SET likeCount = likeCount - 1 WHERE id = ${commentId} AND likeCount > 0`;
      }),
    );
    return this.commentLikeCount(commentId);
  }

  private async commentLikeCount(commentId: number) {
    const row = await this.prisma.comment.findUnique({
      where: { id: commentId },
      select: { likeCount: true },
    });
    return row?.likeCount ?? 0;
  }

  // ───────────── 북마크 (본인만 조회) ─────────────

  async bookmark(postId: number, memberId: number) {
    await idempotentWrite(() =>
      this.prisma.bookmark.create({ data: { postId, memberId } }),
    );
  }

  unbookmark(postId: number, memberId: number) {
    return this.prisma.bookmark.deleteMany({ where: { postId, memberId } });
  }

  /** 내 북마크 — 삭제된 글은 목록에서 제외 */
  async findBookmarks(memberId: number, skip: number, take: number) {
    const where = {
      memberId,
      post: { deletedAt: null },
    } satisfies Prisma.BookmarkWhereInput;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.bookmark.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        include: { post: { include: POST_SUMMARY_INCLUDE } },
      }),
      this.prisma.bookmark.count({ where }),
    ]);
    return { items: rows.map((r) => r.post), total };
  }

  // ───────────── 인기 순위 (MySQL 에서 계산, Redis 는 결과 캐시만) ─────────────

  /** 최근 N일 글 중 점수 = 좋아요×3 + 댓글×2 + 조회수×0.2, 동점이면 최신순 */
  async popularPostIds(days: number, limit: number) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const rows = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT p.id
      FROM tbl_post p
      JOIN tbl_member m ON m.id = p.authorId
      WHERE p.deletedAt IS NULL AND m.memberStatus = 'ACTIVE' AND p.createdAt >= ${since}
      ORDER BY (p.likeCount * 3 + p.commentCount * 2 + p.viewCount * 0.2) DESC, p.createdAt DESC, p.id DESC
      LIMIT ${limit}`;
    return rows.map((r) => Number(r.id));
  }

  findPostsByIds(ids: number[]) {
    return this.prisma.post.findMany({
      where: { id: { in: ids } },
      include: POST_SUMMARY_INCLUDE,
    });
  }

  /** 최근 N일 글에 많이 쓰인 태그 */
  async popularTags(days: number, limit: number) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const rows = await this.prisma.$queryRaw<{ name: string; count: bigint }[]>`
      SELECT t.name, COUNT(*) AS count
      FROM tbl_post_tag pt
      JOIN tbl_tag t ON t.id = pt.tagId
      JOIN tbl_post p ON p.id = pt.postId
      WHERE p.deletedAt IS NULL AND p.createdAt >= ${since}
      GROUP BY t.id, t.name
      ORDER BY count DESC, t.name ASC
      LIMIT ${limit}`;
    return rows.map((r) => ({ name: r.name, count: Number(r.count) }));
  }
}
