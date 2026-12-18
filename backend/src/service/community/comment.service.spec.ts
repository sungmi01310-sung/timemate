import { BadRequestException, ForbiddenException, GoneException, HttpException, NotFoundException } from '@nestjs/common';
import { CommentService } from './comment.service.js';
import { CommunityEvents } from './community.events.js';
import { ReactionService } from './reaction.service.js';
import type { CommentRepository } from '../../repository/community/comment.repository.js';
import type { PostRepository } from '../../repository/community/post.repository.js';
import type { ReactionRepository } from '../../repository/community/reaction.repository.js';
import type { CommunityCacheService } from './community-cache.service.js';
import type { PostService } from './post.service.js';

const at = new Date('2026-12-18T01:00:00Z');
const row = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  postId: 7,
  authorId: 10,
  parentId: null,
  content: `댓글 ${id}`,
  likeCount: 1,
  createdAt: at,
  editedAt: null,
  deletedAt: null,
  author: { id: 10, memberNickname: '작성자', memberProfile: null },
  post: { id: 7, deletedAt: null },
  ...over,
});

function setup() {
  const comments = {
    findTopLevel: vi.fn().mockResolvedValue({ items: [row(1), row(2, { deletedAt: at })], total: 2 }),
    findReplies: vi.fn().mockResolvedValue([row(3, { parentId: 2, authorId: 20 })]),
    findLikedIds: vi.fn().mockResolvedValue(new Set([3])),
    findById: vi.fn().mockResolvedValue(row(1)),
    create: vi.fn((_p: number, a: number, parentId: number | null) => Promise.resolve(row(9, { authorId: a, parentId }))),
    update: vi.fn().mockResolvedValue(row(1, { editedAt: at })),
    softDelete: vi.fn().mockResolvedValue(true),
  };
  const posts = {
    findOwner: vi.fn().mockResolvedValue({ id: 7, authorId: 10, deletedAt: null, bookingId: null, commentCount: 3 }),
    findById: vi.fn().mockResolvedValue({ commentCount: 2 }),
  };
  const cache = { isRateLimited: vi.fn().mockResolvedValue(false), hitRate: vi.fn(), invalidate: vi.fn(), getJson: vi.fn(), setJson: vi.fn() };
  const events = new CommunityEvents();
  const emitted: { name: string; payload: unknown }[] = [];
  for (const name of ['comment.created', 'comment.updated', 'comment.deleted'] as const) events.on(name, (payload) => emitted.push({ name, payload }));
  const service = new CommentService(comments as unknown as CommentRepository, posts as unknown as PostRepository, cache as unknown as CommunityCacheService, events);
  return { service, comments, posts, cache, emitted };
}

describe('CommentService', () => {
  it('목록: 삭제된 부모는 내용·작성자를 숨기고 답글은 유지', async () => {
    const { service } = setup();
    const res = await service.list(7, {}, 20);
    expect(res.items[1]).toMatchObject({ id: 2, deleted: true, content: null, author: null });
    expect(res.items[1].replies[0]).toMatchObject({ id: 3, liked: true, isAuthor: true });
    expect(res.items[0].isAuthor).toBe(false);
  });

  it('삭제된 글에는 댓글 목록·작성 불가 (410), 없는 글 404', async () => {
    const { service, posts } = setup();
    posts.findOwner.mockResolvedValueOnce({ id: 7, authorId: 10, deletedAt: at, bookingId: null });
    await expect(service.create(7, 20, { content: 'hi' })).rejects.toBeInstanceOf(GoneException);
    posts.findOwner.mockResolvedValueOnce(null);
    await expect(service.list(7, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('답글: 다른 글의 댓글·답글의 답글·삭제된 댓글에는 불가', async () => {
    const { service, comments } = setup();
    comments.findById.mockResolvedValueOnce(row(1, { postId: 8 }));
    await expect(service.create(7, 20, { content: 'hi', parentId: 1 })).rejects.toBeInstanceOf(BadRequestException);
    comments.findById.mockResolvedValueOnce(row(3, { parentId: 2 }));
    await expect(service.create(7, 20, { content: 'hi', parentId: 3 })).rejects.toBeInstanceOf(BadRequestException);
    comments.findById.mockResolvedValueOnce(row(1, { deletedAt: at }));
    await expect(service.create(7, 20, { content: 'hi', parentId: 1 })).rejects.toBeInstanceOf(BadRequestException);
    expect(comments.create).not.toHaveBeenCalled();

    const ok = await service.create(7, 20, { content: 'hi', parentId: 1 });
    expect(ok).toMatchObject({ parentId: 1, isAuthor: true });
    expect(comments.create.mock.calls[0][1]).toBe(20);
  });

  it('작성 빈도 초과 → 429', async () => {
    const { service, cache } = setup();
    cache.isRateLimited.mockResolvedValueOnce(true);
    const err = await service.create(7, 20, { content: 'hi' }).catch((e: unknown) => e);
    expect((err as HttpException).getStatus()).toBe(429);
  });

  it('수정·삭제는 본인만, 삭제된 댓글은 410', async () => {
    const { service, comments } = setup();
    await expect(service.update(1, 20, { content: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove(1, 20)).rejects.toBeInstanceOf(ForbiddenException);
    comments.findById.mockResolvedValueOnce(row(1, { deletedAt: at }));
    await expect(service.remove(1, 10)).rejects.toBeInstanceOf(GoneException);
    await expect(service.remove(1, 10)).resolves.toMatchObject({ id: 1, postId: 7 });
    expect(comments.softDelete).toHaveBeenCalledWith(1, 7);
  });

  it('실시간 이벤트: 저장 성공 후에만 발행, 보는 사람과 무관한 값', async () => {
    const { service, cache, comments, emitted } = setup();
    cache.isRateLimited.mockResolvedValueOnce(true);
    await service.create(7, 20, { content: 'hi' }).catch(() => undefined); // 429 → 이벤트 없음
    comments.create.mockRejectedValueOnce(new Error('db down'));
    await service.create(7, 20, { content: 'hi' }).catch(() => undefined); // 저장 실패 → 이벤트 없음
    expect(emitted).toHaveLength(0);

    await service.create(7, 20, { content: 'hi' });
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({ name: 'comment.created', payload: { postId: 7, commentCount: 3, comment: { id: 9, isAuthor: false, liked: false } } });
    await service.remove(1, 10);
    expect(emitted[1]).toMatchObject({ name: 'comment.deleted', payload: { postId: 7, commentId: 1, parentId: null } });
  });
});

describe('ReactionService', () => {
  function setupReaction() {
    const repo = {
      likePost: vi.fn().mockResolvedValue(5),
      unlikePost: vi.fn().mockResolvedValue(4),
      popularPostIds: vi.fn().mockResolvedValue([3, 1]),
      findPostsByIds: vi.fn().mockResolvedValue([{ id: 1 }, { id: 3 }]),
      popularTags: vi.fn().mockResolvedValue([{ name: 'a', count: 2 }]),
    };
    const posts = { findOwner: vi.fn().mockResolvedValue({ id: 7, deletedAt: null }) };
    const postService = { toSummary: vi.fn((p: { id: number }) => ({ id: p.id })) };
    const cache = { getJson: vi.fn().mockResolvedValue(null), setJson: vi.fn(), invalidate: vi.fn() };
    const service = new ReactionService(
      repo as unknown as ReactionRepository,
      posts as unknown as PostRepository,
      postService as unknown as PostService,
      {} as CommentService,
      cache as unknown as CommunityCacheService,
      new CommunityEvents(),
    );
    return { service, repo, posts, cache };
  }

  it('좋아요: 서버 기준 likeCount 반환 + 인기 캐시 무효화', async () => {
    const { service, cache } = setupReaction();
    await expect(service.likePost(7, 20)).resolves.toEqual({ liked: true, likeCount: 5 });
    await expect(service.unlikePost(7, 20)).resolves.toEqual({ liked: false, likeCount: 4 });
    expect(cache.invalidate).toHaveBeenCalledWith('popular-posts');
  });

  it('삭제된 글에는 좋아요 불가', async () => {
    const { service, posts, repo } = setupReaction();
    posts.findOwner.mockResolvedValueOnce({ id: 7, deletedAt: at });
    await expect(service.likePost(7, 20)).rejects.toBeInstanceOf(GoneException);
    expect(repo.likePost).not.toHaveBeenCalled();
  });

  it('인기: 캐시가 없으면 MySQL 순위 순서대로 계산 후 캐시, 있으면 MySQL 조회 안 함', async () => {
    const { service, repo, cache } = setupReaction();
    const res = await service.popular();
    expect(res.posts.map((p) => p.id)).toEqual([3, 1]);
    expect(cache.setJson).toHaveBeenCalledTimes(2);

    cache.getJson.mockResolvedValue([{ id: 99 }]);
    repo.popularPostIds.mockClear();
    const cached = await service.popular();
    expect(cached.posts).toEqual([{ id: 99 }]);
    expect(repo.popularPostIds).not.toHaveBeenCalled();
  });
});
