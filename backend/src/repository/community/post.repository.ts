import { Injectable } from '@nestjs/common';
import { BookingStatus, MemberStatus, PostCategory, type Prisma } from '@prisma/client';
import { PrismaService } from '../../service/prisma/prisma.service.js';

/** 목록 카드에 필요한 관계 (본문 전체는 가져오지만 응답에서는 앞부분만 쓴다) */
export const POST_SUMMARY_INCLUDE = {
  author: { select: { id: true, memberNickname: true, memberProfile: true } },
  images: { orderBy: { sortOrder: 'asc' }, select: { id: true, path: true } },
  tags: { select: { tag: { select: { name: true } } } },
  booking: { select: { talentTitle: true, talent: { select: { category: true } } } },
} satisfies Prisma.PostInclude;

export type PostWithSummary = Prisma.PostGetPayload<{ include: typeof POST_SUMMARY_INCLUDE }>;

/** 공개 목록 조건 = 삭제되지 않은 글 + 활동 중인 회원의 글 */
export const PUBLIC_POST_WHERE = {
  deletedAt: null,
  author: { memberStatus: MemberStatus.ACTIVE },
} satisfies Prisma.PostWhereInput;

export interface PostWriteData {
  category: PostCategory;
  title: string;
  content: string;
  bookingId: number | null;
}

type Tx = Prisma.TransactionClient;

/**
 * 게시글 Repository — Prisma 쿼리만 담당 (검증·권한은 PostService)
 * 학원 PostRepository(findMany + skip/take + count) 구조를 확장했다.
 */
@Injectable()
export class PostRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ───────────── 조회 ─────────────

  async findPage(where: Prisma.PostWhereInput, orderBy: Prisma.PostOrderByWithRelationInput[], skip: number, take: number) {
    const fullWhere = { AND: [PUBLIC_POST_WHERE, where] };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({ where: fullWhere, orderBy, skip, take, include: POST_SUMMARY_INCLUDE }),
      this.prisma.post.count({ where: fullWhere }),
    ]);
    return { items, total };
  }

  /** 삭제된 글도 반환 (서비스에서 404 / 410 을 구분) */
  findById(id: number) {
    return this.prisma.post.findUnique({
      where: { id },
      include: { ...POST_SUMMARY_INCLUDE, author: { select: { id: true, memberNickname: true, memberProfile: true, memberStatus: true } } },
    });
  }

  findOwner(id: number) {
    return this.prisma.post.findUnique({ where: { id }, select: { id: true, authorId: true, deletedAt: true, bookingId: true, commentCount: true } });
  }

  /** 로그인 회원의 좋아요·북마크 여부 (목록 한 페이지 분량) */
  async findViewerFlags(memberId: number, postIds: number[]) {
    if (!postIds.length) return { liked: new Set<number>(), bookmarked: new Set<number>() };
    const [likes, marks] = await this.prisma.$transaction([
      this.prisma.postLike.findMany({ where: { memberId, postId: { in: postIds } }, select: { postId: true } }),
      this.prisma.bookmark.findMany({ where: { memberId, postId: { in: postIds } }, select: { postId: true } }),
    ]);
    return { liked: new Set(likes.map((l) => l.postId)), bookmarked: new Set(marks.map((m) => m.postId)) };
  }

  /** 관련 글: 같은 카테고리 또는 같은 태그, 최신순 */
  findRelated(post: { id: number; category: PostCategory }, tagNames: string[], take: number) {
    return this.prisma.post.findMany({
      where: {
        AND: [
          PUBLIC_POST_WHERE,
          { id: { not: post.id } },
          { OR: [{ category: post.category }, ...(tagNames.length ? [{ tags: { some: { tag: { name: { in: tagNames } } } } }] : [])] },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      include: POST_SUMMARY_INCLUDE,
    });
  }

  /**
   * 조회수 +1 — Raw SQL 로 원자적으로 증가시킨다.
   * (Prisma update 를 쓰면 @updatedAt 이 바뀌어 "수정됨" 표시가 잘못되므로)
   */
  incrementView(id: number) {
    return this.prisma.$executeRaw`UPDATE tbl_post SET viewCount = viewCount + 1 WHERE id = ${id} AND deletedAt IS NULL`;
  }

  // ───────────── 거래 인증 ─────────────

  /** 내가 참여한(신청자 또는 제공자) COMPLETED 거래 */
  findCompletedTrades(memberId: number) {
    return this.prisma.booking.findMany({
      where: { status: BookingStatus.COMPLETED, OR: [{ requesterId: memberId }, { providerId: memberId }] },
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        talentTitle: true,
        completedAt: true,
        updatedAt: true,
        talent: { select: { category: true } },
        reviewPosts: { where: { authorId: memberId, deletedAt: null }, select: { id: true } },
      },
    });
  }

  findCompletedTradeOf(memberId: number, bookingId: number, db: Tx | PrismaService = this.prisma) {
    return db.booking.findFirst({
      where: { id: bookingId, status: BookingStatus.COMPLETED, OR: [{ requesterId: memberId }, { providerId: memberId }] },
      select: { id: true },
    });
  }

  // ───────────── 이미지 ─────────────

  createImage(uploaderId: number, path: string) {
    return this.prisma.postImage.create({ data: { uploaderId, path }, select: { id: true, path: true } });
  }

  countPendingImages(uploaderId: number) {
    return this.prisma.postImage.count({ where: { uploaderId, postId: null } });
  }

  findPendingImage(id: number, uploaderId: number) {
    return this.prisma.postImage.findFirst({ where: { id, uploaderId, postId: null }, select: { id: true, path: true } });
  }

  deleteImage(id: number) {
    return this.prisma.postImage.delete({ where: { id } });
  }

  /** 첨부 가능한 이미지 = 업로더 본인 + (아직 글에 연결 안 됨 또는 이 글의 이미지) */
  private findAttachable(tx: Tx, uploaderId: number, imageIds: number[], postId?: number) {
    return tx.postImage.findMany({
      where: { id: { in: imageIds }, uploaderId, OR: [{ postId: null }, ...(postId ? [{ postId }] : [])] },
      select: { id: true },
    });
  }

  /** 이미지 연결 + 순서 지정. 본인 이미지가 아닌 id 가 섞여 있으면 false */
  private async attachImages(tx: Tx, postId: number, uploaderId: number, imageIds: number[]) {
    const ok = await this.findAttachable(tx, uploaderId, imageIds, postId);
    if (ok.length !== imageIds.length) return false;
    for (const [i, imageId] of imageIds.entries()) {
      await tx.postImage.update({ where: { id: imageId }, data: { postId, sortOrder: i } });
    }
    return true;
  }

  /** 태그 이름 → id (없으면 생성) */
  private async tagIds(tx: Tx, names: string[]) {
    const ids: number[] = [];
    for (const name of names) {
      const tag = await tx.tag.upsert({ where: { name }, update: {}, create: { name }, select: { id: true } });
      ids.push(tag.id);
    }
    return ids;
  }

  // ───────────── 작성·수정·삭제 ─────────────

  /**
   * 글 + 태그 + 이미지 연결을 한 트랜잭션으로 처리.
   * 이미지 소유권이 맞지 않으면 'IMAGE_NOT_OWNED' 를 던져 전체를 되돌린다.
   */
  create(authorId: number, data: PostWriteData, tags: string[], imageIds: number[]) {
    return this.prisma.$transaction(async (tx) => {
      const tagIds = await this.tagIds(tx, tags);
      const post = await tx.post.create({
        data: { ...data, authorId, tags: { create: tagIds.map((tagId) => ({ tagId })) } },
        select: { id: true },
      });
      if (imageIds.length && !(await this.attachImages(tx, post.id, authorId, imageIds))) throw new Error('IMAGE_NOT_OWNED');
      return post;
    });
  }

  /** 수정 — tags / imageIds 를 보냈으면 전체 교체. 빠진 이미지는 삭제 대상으로 반환 */
  update(id: number, authorId: number, data: Partial<PostWriteData>, tags?: string[], imageIds?: number[]) {
    return this.prisma.$transaction(async (tx) => {
      let removedPaths: string[] = [];
      if (tags) {
        const tagIds = await this.tagIds(tx, tags);
        await tx.postTag.deleteMany({ where: { postId: id } });
        await tx.postTag.createMany({ data: tagIds.map((tagId) => ({ postId: id, tagId })) });
      }
      if (imageIds) {
        const removed = await tx.postImage.findMany({ where: { postId: id, id: { notIn: imageIds } }, select: { id: true, path: true } });
        await tx.postImage.deleteMany({ where: { id: { in: removed.map((r) => r.id) } } });
        removedPaths = removed.map((r) => r.path);
        if (imageIds.length && !(await this.attachImages(tx, id, authorId, imageIds))) throw new Error('IMAGE_NOT_OWNED');
      }
      await tx.post.update({ where: { id }, data });
      return { removedPaths };
    });
  }

  /** Soft Delete — 행은 남기고 deletedAt 만 기록. 후기 인증 연결은 풀어 같은 거래로 다시 쓸 수 있게 한다 */
  softDelete(id: number) {
    return this.prisma.post.update({ where: { id }, data: { deletedAt: new Date(), bookingId: null }, select: { id: true } });
  }

  // ───────────── 내 활동 ─────────────

  /** 재능의 거래 인증 후기 — 완료된 거래에 연결된 교환 후기 글만 */
  async findTalentReviews(talentId: number, skip: number, take: number) {
    const where = {
      AND: [PUBLIC_POST_WHERE, { category: PostCategory.REVIEW, booking: { talentId, status: BookingStatus.COMPLETED } }],
    } satisfies Prisma.PostWhereInput;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take, include: POST_SUMMARY_INCLUDE }),
      this.prisma.post.count({ where }),
    ]);
    return { items, total };
  }

  async findByAuthor(authorId: number, skip: number, take: number) {
    const where = { authorId, deletedAt: null } satisfies Prisma.PostWhereInput;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take, include: POST_SUMMARY_INCLUDE }),
      this.prisma.post.count({ where }),
    ]);
    return { items, total };
  }
}
