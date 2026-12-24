import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MemberStatus, PostCategory, Prisma } from '@prisma/client';
import { PostRepository, type PostWithSummary } from '../../repository/community/post.repository.js';
import { MediaStorage } from '../upload/media-storage.service.js';
import { FILE_REF, POST_IMAGE_PURPOSES } from '../../config/upload.constants.js';
import { CommunityCacheService } from './community-cache.service.js';
import type { CreatePostDTO, MyActivityQuery, PostListQuery, UpdatePostDTO } from '../../domain/dto/community.dto.js';
import type {
  PostDetailResponse,
  PostEditResponse,
  PostImageResponse,
  PostPageResponse,
  PostSummaryResponse,
  ReviewableTradeListResponse,
} from '../../domain/response/community.response.js';
import {
  COMMUNITY_PENDING_IMAGE_MAX,
  POST_PAGE_SIZE,
  POST_WRITE_LIMIT,
  POST_WRITE_WINDOW_SECONDS,
  VIEW_DEDUP_SECONDS,
} from '../../config/community.constants.js';
import { toKstIso } from '../../common/util/kst-time.util.js';
import { CommunityEvents } from './community.events.js';
import type { UploadedImageFile } from '../../type/upload.type.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_DAYS = { day: 1, week: 7, month: 30, year: 365 } as const;
const EXCERPT_LENGTH = 160;
const RELATED_COUNT = 4;

/** 조회자 식별: 회원이면 회원 id, 비회원이면 IP 해시 (IP 원문은 Redis 에 저장하지 않음) */
export type Viewer = { memberId?: number; ip?: string };

/**
 * 게시글 서비스 — 작성·수정·삭제·목록·상세·이미지·후기 인증
 * 작성자 ID 는 컨트롤러가 JWT 에서 꺼낸 값만 받는다. (body 의 회원 id 를 신뢰하지 않음)
 * Time Coin 은 다루지 않는다 — 커뮤니티 활동으로 코인을 지급·차감하지 않는다.
 */
@Injectable()
export class PostService {
  constructor(
    private readonly postRepository: PostRepository,
    private readonly imageStorage: MediaStorage,
    private readonly cache: CommunityCacheService,
    private readonly events: CommunityEvents,
  ) {}

  // ───────────────────────── 변환 ─────────────────────────

  toSummary(p: PostWithSummary, flags?: { liked: Set<number>; bookmarked: Set<number> }): PostSummaryResponse {
    const flat = p.content.replace(/\s+/g, ' ').trim();
    return {
      id: p.id,
      category: p.category,
      title: p.title,
      excerpt: flat.length > EXCERPT_LENGTH ? `${flat.slice(0, EXCERPT_LENGTH)}…` : flat,
      thumbnailUrl: this.imageStorage.toPublicUrl(p.images[0]?.path ?? null),
      imageCount: p.images.length,
      tags: p.tags.map((t) => t.tag.name),
      viewCount: p.viewCount,
      likeCount: p.likeCount,
      commentCount: p.commentCount,
      author: { id: p.author.id, nickname: p.author.memberNickname, profileImageUrl: p.author.memberProfile },
      // 실제 완료 거래와 연결된 후기만 인증 표시 (거래 id 는 내보내지 않음)
      verifiedTrade:
        p.category === PostCategory.REVIEW && p.booking ? { talentTitle: p.booking.talentTitle, talentCategory: p.booking.talent.category } : null,
      liked: flags?.liked.has(p.id) ?? false,
      bookmarked: flags?.bookmarked.has(p.id) ?? false,
      edited: p.updatedAt.getTime() - p.createdAt.getTime() > 1000,
      createdAt: toKstIso(p.createdAt),
      updatedAt: toKstIso(p.updatedAt),
    };
  }

  private toDetail(p: PostWithSummary, viewerId: number | undefined, flags?: { liked: Set<number>; bookmarked: Set<number> }): PostDetailResponse {
    const images: PostImageResponse[] = p.images.map((i) => ({ id: i.id, url: this.imageStorage.toPublicUrl(i.path) ?? '' }));
    return Object.assign(this.toSummary(p, flags), { content: p.content, images, isAuthor: viewerId === p.authorId });
  }

  private async withFlags(items: PostWithSummary[], viewerId?: number) {
    const flags = viewerId ? await this.postRepository.findViewerFlags(viewerId, items.map((p) => p.id)) : undefined;
    return items.map((p) => this.toSummary(p, flags));
  }

  // ───────────────────────── 조회 ─────────────────────────

  async list(query: PostListQuery, viewerId?: number): Promise<PostPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? POST_PAGE_SIZE;
    const and: Prisma.PostWhereInput[] = [];

    if (query.q) {
      // 검색 대상: 제목 · 본문 · 작성자 닉네임 · 태그 (MySQL LIKE — Elasticsearch 없음)
      if (query.q.length < 2) throw new BadRequestException('검색어는 2자 이상 입력해 주세요.');
      const tagQ = query.q.replace(/^#+/, '').replace(/\s+/g, '').toLowerCase();
      and.push({
        OR: [
          { title: { contains: query.q } },
          { content: { contains: query.q } },
          { author: { memberNickname: { contains: query.q } } },
          ...(tagQ ? [{ tags: { some: { tag: { name: { contains: tagQ } } } } }] : []),
        ],
      });
    }
    if (query.category) and.push({ category: query.category });
    if (query.tag) and.push({ tags: { some: { tag: { name: query.tag } } } });
    if (query.period && query.period !== 'all') {
      and.push({ createdAt: { gte: new Date(Date.now() - PERIOD_DAYS[query.period] * DAY_MS) } });
    }

    const orderBy: Prisma.PostOrderByWithRelationInput[] =
      query.sort === 'popular'
        ? [{ likeCount: 'desc' }, { commentCount: 'desc' }, { viewCount: 'desc' }, { id: 'desc' }]
        : query.sort === 'comments'
          ? [{ commentCount: 'desc' }, { id: 'desc' }]
          : [{ createdAt: 'desc' }, { id: 'desc' }];

    const { items, total } = await this.postRepository.findPage({ AND: and }, orderBy, (page - 1) * pageSize, pageSize);
    return { items: await this.withFlags(items, viewerId), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  /** 존재 + 공개 여부 확인. 없으면 404, 삭제됐으면 410 */
  private async getVisible(id: number) {
    const post = await this.postRepository.findById(id);
    if (!post || post.author.memberStatus !== MemberStatus.ACTIVE) throw new NotFoundException('게시글을 찾을 수 없어요.');
    if (post.deletedAt) throw new GoneException('삭제된 게시글이에요.');
    return post;
  }

  /** 소켓 방 입장 전 확인 — 볼 수 있는 글인지 (없으면 404, 삭제됐으면 410) */
  async assertReadable(id: number) {
    await this.getVisible(id);
  }

  async detail(id: number, viewer: Viewer): Promise<PostDetailResponse> {
    const post = await this.getVisible(id);

    // 조회수: 같은 사람(회원 id 또는 IP 해시)은 24시간에 1번. Redis 장애 시에도 조회는 계속 된다.
    const viewerKey = viewer.memberId
      ? `m${viewer.memberId}`
      : `ip${createHash('sha256').update(viewer.ip ?? 'unknown').digest('hex').slice(0, 24)}`;
    if (viewer.memberId !== post.authorId && (await this.cache.markViewed(id, viewerKey, VIEW_DEDUP_SECONDS))) {
      await this.postRepository.incrementView(id);
      post.viewCount += 1;
    }

    const flags = viewer.memberId ? await this.postRepository.findViewerFlags(viewer.memberId, [id]) : undefined;
    return this.toDetail(post, viewer.memberId, flags);
  }

  /** 수정 화면용 — 작성자 본인만 (조회수 증가 없음) */
  async forEdit(id: number, memberId: number): Promise<PostEditResponse> {
    const post = await this.getVisible(id);
    if (post.authorId !== memberId) throw new ForbiddenException('본인이 작성한 글만 수정할 수 있어요.');
    return Object.assign(this.toDetail(post, memberId), { tradeId: post.bookingId });
  }

  async related(id: number, viewerId?: number): Promise<PostSummaryResponse[]> {
    const post = await this.getVisible(id);
    const items = await this.postRepository.findRelated(post, post.tags.map((t) => t.tag.name), RELATED_COUNT);
    return this.withFlags(items, viewerId);
  }

  // ───────────────────────── 작성·수정·삭제 ─────────────────────────

  /** 교환 후기 인증 대상 확인: 내가 참여한 COMPLETED 거래만 */
  private async resolveTrade(memberId: number, category: PostCategory, tradeId: number | null | undefined) {
    if (category !== PostCategory.REVIEW || !tradeId) return null;
    const trade = await this.postRepository.findCompletedTradeOf(memberId, tradeId);
    if (!trade) throw new BadRequestException('완료된 내 거래만 후기 인증에 연결할 수 있어요.');
    return trade.id;
  }

  private rethrow(e: unknown): never {
    if (e instanceof Error && e.message === 'IMAGE_NOT_OWNED') throw new BadRequestException('첨부할 수 없는 이미지가 포함되어 있어요. 다시 업로드해 주세요.');
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('이 거래에는 이미 후기를 작성했어요.');
    throw e;
  }

  async create(memberId: number, dto: CreatePostDTO): Promise<PostDetailResponse> {
    if (await this.cache.isRateLimited(`post:${memberId}`, POST_WRITE_LIMIT)) {
      throw new HttpException('글을 너무 자주 작성하고 있어요. 잠시 후 다시 시도해 주세요.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const bookingId = await this.resolveTrade(memberId, dto.category, dto.tradeId);
    let created: { id: number };
    try {
      created = await this.postRepository.create(
        memberId,
        { category: dto.category, title: dto.title, content: dto.content, bookingId },
        dto.tags ?? [],
        dto.imageIds ?? [],
      );
    } catch (e) {
      this.rethrow(e);
    }
    await this.cache.hitRate(`post:${memberId}`, POST_WRITE_WINDOW_SECONDS);
    await this.cache.invalidate('popular-posts', 'popular-tags');
    const post = await this.getVisible(created.id);
    return this.toDetail(post, memberId);
  }

  private async getOwned(id: number, memberId: number) {
    const post = await this.postRepository.findOwner(id);
    if (!post) throw new NotFoundException('게시글을 찾을 수 없어요.');
    if (post.deletedAt) throw new GoneException('삭제된 게시글이에요.');
    if (post.authorId !== memberId) throw new ForbiddenException('본인이 작성한 글만 수정·삭제할 수 있어요.');
    return post;
  }

  async update(id: number, memberId: number, dto: UpdatePostDTO): Promise<PostDetailResponse> {
    await this.getOwned(id, memberId);
    const current = (await this.postRepository.findById(id))!;
    const category = dto.category ?? current.category;
    const tradeId = dto.tradeId === undefined ? current.bookingId : dto.tradeId;
    const bookingId = await this.resolveTrade(memberId, category, tradeId);

    const data = {
      ...(dto.category !== undefined && { category: dto.category }),
      ...(dto.title !== undefined && { title: dto.title }),
      ...(dto.content !== undefined && { content: dto.content }),
      bookingId,
    };
    let removedPaths: string[] = [];
    try {
      ({ removedPaths } = await this.postRepository.update(id, memberId, data, dto.tags, dto.imageIds));
    } catch (e) {
      this.rethrow(e);
    }
    // DB 커밋이 끝난 뒤 파일 삭제 (실패해도 요청은 성공)
    await Promise.all(removedPaths.map((p) => this.imageStorage.remove(p)));
    await this.cache.invalidate('popular-posts', 'popular-tags');
    this.events.emit('post.updated', { postId: id, kind: 'edited' }); // 저장 성공 후에만
    const post = await this.getVisible(id);
    return this.toDetail(post, memberId);
  }

  async remove(id: number, memberId: number) {
    await this.getOwned(id, memberId);
    await this.postRepository.softDelete(id);
    await this.cache.invalidate('popular-posts', 'popular-tags');
    this.events.emit('post.updated', { postId: id, kind: 'deleted' });
    return { id };
  }

  // ───────────────────────── 이미지 ─────────────────────────

  /**
   * 게시글·모임·챌린지 이미지 준비 — PostImage(첨부 전) 를 만들고 id 를 돌려준다 (이후 흐름은 기존 그대로)
   * STEP 16 — fileId: 직접 업로드로 검증된 파일 연결 / 없으면 기존 multipart 파일을 같은 규칙으로 검증해 저장
   */
  async uploadImage(memberId: number, file: UploadedImageFile | undefined, fileId?: string): Promise<PostImageResponse> {
    if ((await this.postRepository.countPendingImages(memberId)) >= COMMUNITY_PENDING_IMAGE_MAX) {
      throw new BadRequestException('글에 첨부되지 않은 이미지가 너무 많아요. 작성 중인 글을 등록하거나 이미지를 삭제해 주세요.');
    }
    const path = fileId
      ? await this.imageStorage.claim(memberId, fileId, POST_IMAGE_PURPOSES, FILE_REF.POST_IMAGE, null)
      : await this.imageStorage.saveDirect(memberId, 'COMMUNITY', file, FILE_REF.POST_IMAGE, null);
    try {
      const image = await this.postRepository.createImage(memberId, path);
      return { id: image.id, url: this.imageStorage.toPublicUrl(image.path) ?? '' };
    } catch (e) {
      await this.imageStorage.unclaim(path); // DB 저장 실패 → 연결 해제 (정리 작업이 삭제)
      throw e;
    }
  }

  /** 아직 글에 연결되지 않은 내 이미지만 삭제 가능 (연결된 이미지는 글 수정으로 뺀다) */
  async removeImage(imageId: number, memberId: number) {
    const image = await this.postRepository.findPendingImage(imageId, memberId);
    if (!image) throw new NotFoundException('삭제할 수 있는 이미지가 없어요.');
    await this.postRepository.deleteImage(image.id);
    await this.imageStorage.remove(image.path);
    return { id: image.id };
  }

  // ───────────────────────── 후기 인증·내 활동 ─────────────────────────

  async reviewableTrades(memberId: number): Promise<ReviewableTradeListResponse> {
    const rows = await this.postRepository.findCompletedTrades(memberId);
    return {
      items: rows.map((b) => ({
        tradeId: b.id,
        talentTitle: b.talentTitle,
        talentCategory: b.talent.category,
        completedAt: toKstIso(b.completedAt ?? b.updatedAt),
        reviewed: b.reviewPosts.length > 0,
      })),
    };
  }

  /** 재능 상세 "후기" 영역 — 거래 인증 후기만 (거래 id·상대방 정보는 응답에 넣지 않음) */
  async talentReviews(talentId: number, query: MyActivityQuery, viewerId?: number): Promise<PostPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 5;
    const { items, total } = await this.postRepository.findTalentReviews(talentId, (page - 1) * pageSize, pageSize);
    return { items: await this.withFlags(items, viewerId), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async myPosts(memberId: number, query: MyActivityQuery): Promise<PostPageResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? POST_PAGE_SIZE;
    const { items, total } = await this.postRepository.findByAuthor(memberId, (page - 1) * pageSize, pageSize);
    return { items: await this.withFlags(items, memberId), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }
}
