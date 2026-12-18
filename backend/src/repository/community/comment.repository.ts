import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';

export const COMMENT_INCLUDE = {
  author: { select: { id: true, memberNickname: true, memberProfile: true } },
} satisfies Prisma.CommentInclude;

export type CommentRow = Prisma.CommentGetPayload<{ include: typeof COMMENT_INCLUDE }>;

/**
 * 댓글 Repository — Self Relation(parentId) 으로 1단계 대댓글
 * 게시글의 commentCount 는 댓글 생성/삭제와 같은 트랜잭션에서 증감한다.
 */
@Injectable()
export class CommentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 최상위 댓글 페이지 (삭제됐어도 살아 있는 답글이 있으면 자리 유지) */
  async findTopLevel(postId: number, skip: number, take: number) {
    const where = {
      postId,
      parentId: null,
      OR: [{ deletedAt: null }, { replies: { some: { deletedAt: null } } }],
    } satisfies Prisma.CommentWhereInput;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.comment.findMany({ where, orderBy: { id: 'asc' }, skip, take, include: COMMENT_INCLUDE }),
      this.prisma.comment.count({ where }),
    ]);
    return { items, total };
  }

  findReplies(parentIds: number[]) {
    if (!parentIds.length) return Promise.resolve([] as CommentRow[]);
    return this.prisma.comment.findMany({
      where: { parentId: { in: parentIds }, deletedAt: null },
      orderBy: { id: 'asc' },
      include: COMMENT_INCLUDE,
    });
  }

  findLikedIds(memberId: number, commentIds: number[]) {
    if (!commentIds.length) return Promise.resolve(new Set<number>());
    return this.prisma.commentLike
      .findMany({ where: { memberId, commentId: { in: commentIds } }, select: { commentId: true } })
      .then((rows) => new Set(rows.map((r) => r.commentId)));
  }

  findById(id: number) {
    return this.prisma.comment.findUnique({ where: { id }, include: { ...COMMENT_INCLUDE, post: { select: { id: true, deletedAt: true } } } });
  }

  /** 댓글 생성 + 게시글 댓글 수 +1 (한 트랜잭션) */
  create(postId: number, authorId: number, parentId: number | null, content: string) {
    return this.prisma.$transaction(async (tx) => {
      const comment = await tx.comment.create({ data: { postId, authorId, parentId, content }, include: COMMENT_INCLUDE });
      await tx.$executeRaw`UPDATE tbl_post SET commentCount = commentCount + 1 WHERE id = ${postId}`;
      return comment;
    });
  }

  update(id: number, content: string) {
    return this.prisma.comment.update({ where: { id }, data: { content, editedAt: new Date() }, include: COMMENT_INCLUDE });
  }

  /**
   * Soft Delete + 댓글 수 -1. 이미 삭제된 댓글이면(동시 요청) 아무것도 하지 않는다.
   * 답글이 있는 부모 댓글은 "삭제된 댓글입니다"로 자리만 남는다.
   */
  softDelete(id: number, postId: number) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.comment.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
      if (count === 1) await tx.$executeRaw`UPDATE tbl_post SET commentCount = commentCount - 1 WHERE id = ${postId} AND commentCount > 0`;
      return count === 1;
    });
  }

  findByAuthor(authorId: number, skip: number, take: number) {
    const where = { authorId, deletedAt: null, post: { deletedAt: null } } satisfies Prisma.CommentWhereInput;
    return this.prisma.$transaction([
      this.prisma.comment.findMany({
        where,
        orderBy: { id: 'desc' },
        skip,
        take,
        include: { post: { select: { id: true, title: true } } },
      }),
      this.prisma.comment.count({ where }),
    ]);
  }
}
