import { GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { ReactionRepository } from '../../repository/community/reaction.repository.js';
import { PostRepository } from '../../repository/community/post.repository.js';
import { PostService } from './post.service.js';
import { CommentService } from './comment.service.js';
import { CommunityCacheService } from './community-cache.service.js';
import { CommunityEvents } from './community.events.js';
import type { MyActivityQuery } from '../../domain/dto/community.dto.js';
import type {
  BookmarkResultResponse,
  CommunityPopularResponse,
  LikeResultResponse,
  PostPageResponse,
} from '../../domain/response/community.response.js';
import {
  POPULAR_CACHE_SECONDS,
  POPULAR_POST_COUNT,
  POPULAR_TAG_COUNT,
  POPULAR_TAG_WINDOW_DAYS,
  POPULAR_WINDOW_DAYS,
  POST_PAGE_SIZE,
} from '../../config/community.constants.js';

/**
 * 좋아요 · 북마크 · 인기 글/태그
 * - 응답의 likeCount 는 항상 MySQL 에서 다시 읽은 값 → 프론트는 Optimistic Update 후 이 값으로 맞춘다.
 * - 인기 데이터: MySQL 에서 계산 → Redis 에 5분 캐시. Redis 장애면 매번 MySQL 에서 계산.
 */
@Injectable()
export class ReactionService {
  constructor(
    private readonly reactionRepository: ReactionRepository,
    private readonly postRepository: PostRepository,
    private readonly postService: PostService,
    private readonly commentService: CommentService,
    private readonly cache: CommunityCacheService,
    private readonly events: CommunityEvents,
  ) {}

  private async assertPostOpen(postId: number) {
    const post = await this.postRepository.findOwner(postId);
    if (!post) throw new NotFoundException('게시글을 찾을 수 없어요.');
    if (post.deletedAt) throw new GoneException('삭제된 게시글이에요.');
  }

  async likePost(postId: number, memberId: number): Promise<LikeResultResponse> {
    await this.assertPostOpen(postId);
    const likeCount = await this.reactionRepository.likePost(postId, memberId);
    await this.cache.invalidate('popular-posts');
    this.events.emit('post.updated', { postId, kind: 'counts', likeCount });
    this.events.emit('notify.postLiked', { postId, likerId: memberId });
    return { liked: true, likeCount };
  }

  async unlikePost(postId: number, memberId: number): Promise<LikeResultResponse> {
    await this.assertPostOpen(postId);
    const likeCount = await this.reactionRepository.unlikePost(postId, memberId);
    await this.cache.invalidate('popular-posts');
    this.events.emit('post.updated', { postId, kind: 'counts', likeCount });
    return { liked: false, likeCount };
  }

  async likeComment(commentId: number, memberId: number): Promise<LikeResultResponse> {
    await this.commentService.assertLikable(commentId);
    return { liked: true, likeCount: await this.reactionRepository.likeComment(commentId, memberId) };
  }

  async unlikeComment(commentId: number, memberId: number): Promise<LikeResultResponse> {
    await this.commentService.assertLikable(commentId);
    return { liked: false, likeCount: await this.reactionRepository.unlikeComment(commentId, memberId) };
  }

  async bookmark(postId: number, memberId: number): Promise<BookmarkResultResponse> {
    await this.assertPostOpen(postId);
    await this.reactionRepository.bookmark(postId, memberId);
    return { bookmarked: true };
  }

  /** 해제는 글이 삭제됐어도 가능 (내 북마크 정리) */
  async unbookmark(postId: number, memberId: number): Promise<BookmarkResultResponse> {
    await this.reactionRepository.unbookmark(postId, memberId);
    return { bookmarked: false };
  }

  /** 내 북마크 — memberId 는 JWT 에서만 (다른 사람 북마크 조회 API 없음) */
  async myBookmarks(memberId: number, query: MyActivityQuery): Promise<PostPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? POST_PAGE_SIZE;
    const { items, total } = await this.reactionRepository.findBookmarks(memberId, (page - 1) * pageSize, pageSize);
    const flags = await this.postRepository.findViewerFlags(memberId, items.map((p) => p.id));
    return { items: items.map((p) => this.postService.toSummary(p, flags)), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async popular(): Promise<CommunityPopularResponse> {
    let posts = await this.cache.getJson<CommunityPopularResponse['posts']>('popular-posts');
    if (!posts) {
      const ids = await this.reactionRepository.popularPostIds(POPULAR_WINDOW_DAYS, POPULAR_POST_COUNT);
      const rows = await this.reactionRepository.findPostsByIds(ids);
      const byId = new Map(rows.map((r) => [r.id, r]));
      // 사이드바용이라 로그인 회원별 liked/bookmarked 는 넣지 않는다 (캐시를 모든 사용자가 공유)
      posts = ids.flatMap((id) => (byId.has(id) ? [this.postService.toSummary(byId.get(id)!)] : []));
      await this.cache.setJson('popular-posts', posts, POPULAR_CACHE_SECONDS);
    }
    let tags = await this.cache.getJson<CommunityPopularResponse['tags']>('popular-tags');
    if (!tags) {
      tags = await this.reactionRepository.popularTags(POPULAR_TAG_WINDOW_DAYS, POPULAR_TAG_COUNT);
      await this.cache.setJson('popular-tags', tags, POPULAR_CACHE_SECONDS);
    }
    return { posts, tags };
  }
}
