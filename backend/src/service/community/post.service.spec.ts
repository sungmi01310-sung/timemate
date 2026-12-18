import { BadRequestException, ConflictException, ForbiddenException, GoneException, HttpException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CommunityEvents } from './community.events.js';
import { PostService } from './post.service.js';
import type { PostRepository } from '../../repository/community/post.repository.js';
import type { CommunityImageStorage } from './community-image.storage.js';
import type { CommunityCacheService } from './community-cache.service.js';

const created = new Date('2026-12-18T01:00:00Z');

const post = (over: Record<string, unknown> = {}) => ({
  id: 7,
  authorId: 10,
  category: 'FREE',
  title: '제목입니다',
  content: '본문 '.repeat(100),
  viewCount: 3,
  likeCount: 1,
  commentCount: 0,
  bookingId: null,
  createdAt: created,
  updatedAt: created,
  deletedAt: null,
  author: { id: 10, memberNickname: '작성자', memberProfile: null, memberStatus: 'ACTIVE' },
  images: [{ id: 1, path: '/uploads/community/a.webp' }],
  tags: [{ tag: { name: '포토샵' } }],
  booking: null,
  ...over,
});

function setup() {
  const repo = {
    findById: vi.fn().mockResolvedValue(post()),
    findOwner: vi.fn().mockResolvedValue({ id: 7, authorId: 10, deletedAt: null, bookingId: null }),
    findViewerFlags: vi.fn().mockResolvedValue({ liked: new Set([7]), bookmarked: new Set<number>() }),
    incrementView: vi.fn().mockResolvedValue(1),
    findPage: vi.fn().mockResolvedValue({ items: [post()], total: 1 }),
    create: vi.fn().mockResolvedValue({ id: 7 }),
    update: vi.fn().mockResolvedValue({ removedPaths: ['/uploads/community/old.webp'] }),
    softDelete: vi.fn().mockResolvedValue({ id: 7 }),
    findCompletedTradeOf: vi.fn().mockResolvedValue(null),
    countPendingImages: vi.fn().mockResolvedValue(0),
  };
  const storage = { toPublicUrl: vi.fn((p: string | null) => (p ? `http://x${p}` : null)), remove: vi.fn(), save: vi.fn() };
  const cache = {
    markViewed: vi.fn().mockResolvedValue(true),
    isRateLimited: vi.fn().mockResolvedValue(false),
    hitRate: vi.fn(),
    invalidate: vi.fn(),
  };
  const service = new PostService(
    repo as unknown as PostRepository,
    storage as unknown as CommunityImageStorage,
    cache as unknown as CommunityCacheService,
    new CommunityEvents(),
  );
  return { service, repo, storage, cache };
}

describe('PostService', () => {
  it('목록: 비회원은 liked/bookmarked 가 false, 본문은 160자 요약', async () => {
    const { service, repo } = setup();
    const res = await service.list({});
    expect(repo.findViewerFlags).not.toHaveBeenCalled();
    expect(res.items[0].liked).toBe(false);
    expect(res.items[0].excerpt.length).toBeLessThanOrEqual(161);
    expect(res.totalPages).toBe(1);
  });

  it('목록: 검색어가 1자면 400', async () => {
    const { service } = setup();
    await expect(service.list({ q: 'a' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('목록: 검색 조건은 제목·본문·닉네임·태그를 OR 로 묶는다', async () => {
    const { service, repo } = setup();
    await service.list({ q: '포토샵', sort: 'popular' }, 20);
    const where = repo.findPage.mock.calls[0][0] as { AND: { OR: object[] }[] };
    expect(where.AND[0].OR).toHaveLength(4);
    expect(repo.findPage.mock.calls[0][1][0]).toEqual({ likeCount: 'desc' });
    expect(repo.findViewerFlags).toHaveBeenCalledWith(20, [7]);
  });

  it('상세: 없는 글 404, 삭제된 글 410, 탈퇴 회원 글 404', async () => {
    const { service, repo } = setup();
    repo.findById.mockResolvedValueOnce(null);
    await expect(service.detail(1, {})).rejects.toBeInstanceOf(NotFoundException);
    repo.findById.mockResolvedValueOnce(post({ deletedAt: new Date() }));
    await expect(service.detail(7, {})).rejects.toBeInstanceOf(GoneException);
    repo.findById.mockResolvedValueOnce(post({ author: { id: 10, memberNickname: 'x', memberProfile: null, memberStatus: 'WITHDRAWN' } }));
    await expect(service.detail(7, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('상세: 처음 보는 사람만 조회수 +1, 작성자 본인은 세지 않음', async () => {
    const { service, repo, cache } = setup();
    const res = await service.detail(7, { memberId: 20 });
    expect(repo.incrementView).toHaveBeenCalledTimes(1);
    expect(res.viewCount).toBe(4);
    expect(res.isAuthor).toBe(false);
    expect(res.liked).toBe(true);

    cache.markViewed.mockResolvedValueOnce(false);
    await service.detail(7, { memberId: 20 });
    expect(repo.incrementView).toHaveBeenCalledTimes(1);

    const own = await service.detail(7, { memberId: 10 });
    expect(own.isAuthor).toBe(true);
    expect(repo.incrementView).toHaveBeenCalledTimes(1);
  });

  it('비회원 조회는 IP 원문이 아닌 해시로 구분', async () => {
    const { service, cache } = setup();
    await service.detail(7, { ip: '1.2.3.4' });
    const key = cache.markViewed.mock.calls[0][1] as string;
    expect(key.startsWith('ip')).toBe(true);
    expect(key).not.toContain('1.2.3.4');
  });

  it('작성: 작성자는 인자로 받은 JWT 회원, 빈도 초과 시 429', async () => {
    const { service, repo, cache } = setup();
    await service.create(10, { category: 'FREE', title: '제목입니다', content: '본문입니다', tags: ['a'] } as never);
    expect(repo.create.mock.calls[0][0]).toBe(10);
    expect(cache.invalidate).toHaveBeenCalled();

    cache.isRateLimited.mockResolvedValueOnce(true);
    const err = await service.create(10, { category: 'FREE', title: '제목입니다', content: '본문입니다' } as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(429);
  });

  it('작성: 교환 후기는 내가 참여한 완료 거래만 연결', async () => {
    const { service, repo } = setup();
    await expect(service.create(10, { category: 'REVIEW', title: '후기입니다', content: '좋았어요!!', tradeId: 99 } as never)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repo.create).not.toHaveBeenCalled();

    repo.findCompletedTradeOf.mockResolvedValueOnce({ id: 31 });
    await service.create(10, { category: 'REVIEW', title: '후기입니다', content: '좋았어요!!', tradeId: 31 } as never);
    expect(repo.create.mock.calls[0][1].bookingId).toBe(31);
  });

  it('작성: 남의 이미지 id → 400, 같은 거래 후기 중복 → 409', async () => {
    const { service, repo } = setup();
    repo.create.mockRejectedValueOnce(new Error('IMAGE_NOT_OWNED'));
    await expect(service.create(10, { category: 'FREE', title: '제목입니다', content: '본문입니다', imageIds: [5] } as never)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    repo.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await expect(service.create(10, { category: 'FREE', title: '제목입니다', content: '본문입니다' } as never)).rejects.toBeInstanceOf(ConflictException);
  });

  it('수정·삭제: 다른 사람 글은 403, 삭제된 글은 410', async () => {
    const { service, repo } = setup();
    await expect(service.update(7, 20, { title: '바꿈' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove(7, 20)).rejects.toBeInstanceOf(ForbiddenException);
    repo.findOwner.mockResolvedValueOnce({ id: 7, authorId: 10, deletedAt: new Date(), bookingId: null });
    await expect(service.remove(7, 10)).rejects.toBeInstanceOf(GoneException);
    expect(repo.softDelete).not.toHaveBeenCalled();
  });

  it('수정: 후기가 아닌 카테고리로 바꾸면 거래 연결 해제, 빠진 이미지 파일 삭제', async () => {
    const { service, repo, storage } = setup();
    repo.findById.mockResolvedValue(post({ category: 'REVIEW', bookingId: 31 }));
    await service.update(7, 10, { category: 'FREE' as never, imageIds: [] });
    expect(repo.update.mock.calls[0][2]).toMatchObject({ category: 'FREE', bookingId: null });
    expect(storage.remove).toHaveBeenCalledWith('/uploads/community/old.webp');
  });

  it('삭제: 본인 글은 Soft Delete', async () => {
    const { service, repo } = setup();
    await expect(service.remove(7, 10)).resolves.toEqual({ id: 7 });
    expect(repo.softDelete).toHaveBeenCalledWith(7);
  });
});
