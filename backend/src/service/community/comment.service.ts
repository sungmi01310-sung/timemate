import { BadRequestException, ForbiddenException, GoneException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { CommentRepository, type CommentRow } from '../../repository/community/comment.repository.js';
import { PostRepository } from '../../repository/community/post.repository.js';
import { CommunityCacheService } from './community-cache.service.js';
import { CommunityEvents } from './community.events.js';
import type { CommentListQuery, CreateCommentDTO, MyActivityQuery, UpdateCommentDTO } from '../../domain/dto/community.dto.js';
import type { CommentPageResponse, CommentResponse, CommentThreadResponse, MyCommentPageResponse } from '../../domain/response/community.response.js';
import { COMMENT_PAGE_SIZE, COMMENT_WRITE_LIMIT, COMMENT_WRITE_WINDOW_SECONDS, POST_PAGE_SIZE } from '../../config/community.constants.js';
import { toKstIso } from '../../common/util/kst-time.util.js';

/**
 * 댓글 서비스 — 댓글·대댓글(1단계) 작성·수정·삭제·목록
 * 작성자 = JWT 회원. 삭제는 Soft Delete, 답글이 남아 있는 부모는 "삭제된 댓글입니다"로 표시.
 */
@Injectable()
export class CommentService {
  constructor(
    private readonly commentRepository: CommentRepository,
    private readonly postRepository: PostRepository,
    private readonly cache: CommunityCacheService,
    private readonly events: CommunityEvents,
  ) {}

  private async commentCountOf(postId: number) {
    return (await this.postRepository.findOwner(postId))?.commentCount ?? 0;
  }

  toResponse(c: CommentRow, viewerId?: number, liked?: Set<number>): CommentResponse {
    const deleted = !!c.deletedAt;
    return {
      id: c.id,
      parentId: c.parentId,
      content: deleted ? null : c.content,
      deleted,
      author: deleted ? null : { id: c.author.id, nickname: c.author.memberNickname, profileImageUrl: c.author.memberProfile },
      likeCount: deleted ? 0 : c.likeCount,
      liked: !deleted && (liked?.has(c.id) ?? false),
      isAuthor: !deleted && viewerId === c.authorId,
      edited: !!c.editedAt,
      createdAt: toKstIso(c.createdAt),
    };
  }

  /** 댓글을 달 수 있는 글인지: 없으면 404, 삭제됐으면 410 */
  private async assertPostOpen(postId: number) {
    const post = await this.postRepository.findOwner(postId);
    if (!post) throw new NotFoundException('게시글을 찾을 수 없어요.');
    if (post.deletedAt) throw new GoneException('삭제된 게시글이에요.');
    return post;
  }

  async list(postId: number, query: CommentListQuery, viewerId?: number): Promise<CommentPageResponse> {
    await this.assertPostOpen(postId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? COMMENT_PAGE_SIZE;
    const { items, total } = await this.commentRepository.findTopLevel(postId, (page - 1) * pageSize, pageSize);
    const replies = await this.commentRepository.findReplies(items.map((c) => c.id));
    const liked = viewerId ? await this.commentRepository.findLikedIds(viewerId, [...items, ...replies].map((c) => c.id)) : undefined;

    const byParent = new Map<number, CommentResponse[]>();
    for (const r of replies) {
      const list = byParent.get(r.parentId!) ?? [];
      list.push(this.toResponse(r, viewerId, liked));
      byParent.set(r.parentId!, list);
    }
    const threads: CommentThreadResponse[] = items.map((c) => Object.assign(this.toResponse(c, viewerId, liked), { replies: byParent.get(c.id) ?? [] }));
    const post = await this.postRepository.findById(postId);
    return { items: threads, total, page, pageSize, totalPages: Math.ceil(total / pageSize), commentCount: post?.commentCount ?? 0 };
  }

  async create(postId: number, memberId: number, dto: CreateCommentDTO): Promise<CommentResponse> {
    await this.assertPostOpen(postId);
    if (await this.cache.isRateLimited(`comment:${memberId}`, COMMENT_WRITE_LIMIT)) {
      throw new HttpException('댓글을 너무 자주 작성하고 있어요. 잠시 후 다시 시도해 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }
    let parentId: number | null = null;
    if (dto.parentId) {
      const parent = await this.commentRepository.findById(dto.parentId);
      // 부모는 같은 글의 "살아 있는 최상위 댓글"이어야 한다 (대댓글의 대댓글 X)
      if (!parent || parent.postId !== postId || parent.parentId !== null) throw new BadRequestException('답글을 달 수 없는 댓글이에요.');
      if (parent.deletedAt) throw new BadRequestException('삭제된 댓글에는 답글을 달 수 없어요.');
      parentId = parent.id;
    }
    const comment = await this.commentRepository.create(postId, memberId, parentId, dto.content);
    await this.cache.hitRate(`comment:${memberId}`, COMMENT_WRITE_WINDOW_SECONDS);
    await this.cache.invalidate('popular-posts');
    // DB 저장 성공 후에만 같은 글을 보고 있는 사람들에게 알림 (보는 사람과 무관한 값으로)
    this.events.emit('comment.created', { postId, comment: this.toResponse(comment), commentCount: await this.commentCountOf(postId) });
    return this.toResponse(comment, memberId);
  }

  private async getOwned(id: number, memberId: number) {
    const c = await this.commentRepository.findById(id);
    if (!c || c.post.deletedAt) throw new NotFoundException('댓글을 찾을 수 없어요.');
    if (c.deletedAt) throw new GoneException('삭제된 댓글이에요.');
    if (c.authorId !== memberId) throw new ForbiddenException('본인이 작성한 댓글만 수정·삭제할 수 있어요.');
    return c;
  }

  async update(id: number, memberId: number, dto: UpdateCommentDTO): Promise<CommentResponse> {
    const c = await this.getOwned(id, memberId);
    const updated = await this.commentRepository.update(id, dto.content);
    this.events.emit('comment.updated', { postId: c.postId, comment: this.toResponse(updated) });
    return this.toResponse(updated, memberId);
  }

  async remove(id: number, memberId: number) {
    const c = await this.getOwned(id, memberId);
    await this.commentRepository.softDelete(id, c.postId);
    await this.cache.invalidate('popular-posts');
    this.events.emit('comment.deleted', { postId: c.postId, commentId: id, parentId: c.parentId, commentCount: await this.commentCountOf(c.postId) });
    return { id, postId: c.postId, parentId: c.parentId };
  }

  /** 좋아요 대상 댓글 확인 (삭제된 댓글·글은 불가) */
  async assertLikable(id: number) {
    const c = await this.commentRepository.findById(id);
    if (!c || c.post.deletedAt) throw new NotFoundException('댓글을 찾을 수 없어요.');
    if (c.deletedAt) throw new GoneException('삭제된 댓글이에요.');
    return c;
  }

  async myComments(memberId: number, query: MyActivityQuery): Promise<MyCommentPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? POST_PAGE_SIZE;
    const [rows, total] = await this.commentRepository.findByAuthor(memberId, (page - 1) * pageSize, pageSize);
    return {
      items: rows.map((c) => ({ id: c.id, content: c.content, postId: c.post.id, postTitle: c.post.title, createdAt: toKstIso(c.createdAt) })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
}
