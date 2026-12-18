import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PostCategory, TalentCategory } from '@prisma/client';

/** 작성자 공개 정보 — 이메일·실명 등 개인정보는 포함하지 않는다 */
export class PostAuthorResponse {
  @ApiProperty({ example: 3 })
  id: number;

  @ApiProperty({ example: '민지메이트' })
  nickname: string;

  @ApiPropertyOptional({ example: null, nullable: true })
  profileImageUrl: string | null;
}

/** 교환 후기 인증 표시 — 거래 id·상대방·일시는 노출하지 않는다 */
export class VerifiedTradeResponse {
  @ApiProperty({ example: '왕초보를 위한 프리미어 프로 영상 편집' })
  talentTitle: string;

  @ApiProperty({ enum: TalentCategory, example: TalentCategory.video })
  talentCategory: TalentCategory;
}

/** 목록 카드 */
export class PostSummaryResponse {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ enum: PostCategory, example: PostCategory.FREE })
  category: PostCategory;

  @ApiProperty({ example: '포토샵 독학 3개월 차, 이렇게 공부했어요' })
  title: string;

  @ApiProperty({ example: '처음엔 레이어 개념도 몰랐는데 ...', description: '본문 앞부분 (최대 160자, 일반 텍스트)' })
  excerpt: string;

  @ApiPropertyOptional({ example: 'http://localhost:4000/uploads/community/3f2c….webp', nullable: true })
  thumbnailUrl: string | null;

  @ApiProperty({ example: 2 })
  imageCount: number;

  @ApiProperty({ type: [String], example: ['포토샵', '독학'] })
  tags: string[];

  @ApiProperty({ example: 42 })
  viewCount: number;

  @ApiProperty({ example: 5 })
  likeCount: number;

  @ApiProperty({ example: 3 })
  commentCount: number;

  @ApiProperty({ type: PostAuthorResponse })
  author: PostAuthorResponse;

  @ApiPropertyOptional({ type: VerifiedTradeResponse, nullable: true, description: '실제 완료 거래 참여자가 쓴 교환 후기면 표시' })
  verifiedTrade: VerifiedTradeResponse | null;

  @ApiProperty({ example: false, description: '로그인 회원이 좋아요를 눌렀는지 (비회원은 false)' })
  liked: boolean;

  @ApiProperty({ example: false, description: '로그인 회원이 북마크했는지 (비회원은 false)' })
  bookmarked: boolean;

  @ApiProperty({ example: false, description: '작성 후 수정된 글인지' })
  edited: boolean;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  updatedAt: string;
}

export class PostImageResponse {
  @ApiProperty({ example: 12 })
  id: number;

  @ApiProperty({ example: 'http://localhost:4000/uploads/community/3f2c….webp' })
  url: string;
}

/** 상세 */
export class PostDetailResponse extends PostSummaryResponse {
  @ApiProperty({ example: '처음엔 레이어 개념도 몰랐는데 ...', description: '일반 텍스트 — 화면에서 HTML 로 해석하지 않는다' })
  content: string;

  @ApiProperty({ type: [PostImageResponse] })
  images: PostImageResponse[];

  @ApiProperty({ example: false, description: '로그인 회원이 작성자인지 (수정·삭제 버튼 표시용, 권한은 서버가 다시 확인)' })
  isAuthor: boolean;
}

/** 수정 화면용 — 작성자 본인에게만. 연결된 거래 id 를 포함한다 */
export class PostEditResponse extends PostDetailResponse {
  @ApiPropertyOptional({ example: 31, nullable: true })
  tradeId: number | null;
}

export class PostPageResponse {
  @ApiProperty({ type: [PostSummaryResponse] })
  items: PostSummaryResponse[];

  @ApiProperty({ example: 37 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 10 })
  pageSize: number;

  @ApiProperty({ example: 4 })
  totalPages: number;
}

/** 후기를 쓸 수 있는 내 완료 거래 (본인에게만) */
export class ReviewableTradeResponse {
  @ApiProperty({ example: 31 })
  tradeId: number;

  @ApiProperty({ example: '왕초보를 위한 프리미어 프로 영상 편집' })
  talentTitle: string;

  @ApiProperty({ enum: TalentCategory })
  talentCategory: TalentCategory;

  @ApiProperty({ example: '2026-12-10T21:00:00+09:00' })
  completedAt: string;

  @ApiProperty({ example: false, description: '이미 이 거래로 후기를 썼는지' })
  reviewed: boolean;
}

export class ReviewableTradeListResponse {
  @ApiProperty({ type: [ReviewableTradeResponse] })
  items: ReviewableTradeResponse[];
}

/** 댓글 — 삭제된 댓글은 내용·작성자를 비우고 deleted=true ("삭제된 댓글입니다") */
export class CommentResponse {
  @ApiProperty({ example: 12 })
  id: number;

  @ApiPropertyOptional({ example: null, nullable: true, description: '대댓글이면 부모 댓글 id' })
  parentId: number | null;

  @ApiPropertyOptional({ example: '좋은 정보 감사합니다!', nullable: true, description: '삭제된 댓글이면 null' })
  content: string | null;

  @ApiProperty({ example: false })
  deleted: boolean;

  @ApiPropertyOptional({ type: PostAuthorResponse, nullable: true, description: '삭제된 댓글이면 null' })
  author: PostAuthorResponse | null;

  @ApiProperty({ example: 2 })
  likeCount: number;

  @ApiProperty({ example: false })
  liked: boolean;

  @ApiProperty({ example: false, description: '로그인 회원이 작성자인지' })
  isAuthor: boolean;

  @ApiProperty({ example: false })
  edited: boolean;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;
}

export class CommentThreadResponse extends CommentResponse {
  @ApiProperty({ type: [CommentResponse] })
  replies: CommentResponse[];
}

export class CommentPageResponse {
  @ApiProperty({ type: [CommentThreadResponse] })
  items: CommentThreadResponse[];

  @ApiProperty({ example: 8, description: '최상위 댓글 수 (페이지 계산용)' })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  pageSize: number;

  @ApiProperty({ example: 1 })
  totalPages: number;

  @ApiProperty({ example: 11, description: '게시글의 전체 댓글 수 (답글 포함, 삭제 제외)' })
  commentCount: number;
}

export class LikeResultResponse {
  @ApiProperty({ example: true })
  liked: boolean;

  @ApiProperty({ example: 6, description: '서버(MySQL) 기준 최신 좋아요 수' })
  likeCount: number;
}

export class BookmarkResultResponse {
  @ApiProperty({ example: true })
  bookmarked: boolean;
}

export class PopularTagResponse {
  @ApiProperty({ example: '포토샵' })
  name: string;

  @ApiProperty({ example: 4 })
  count: number;
}

export class CommunityPopularResponse {
  @ApiProperty({ type: [PostSummaryResponse], description: '최근 7일 인기 글 TOP5 (좋아요×3 + 댓글×2 + 조회수×0.2)' })
  posts: PostSummaryResponse[];

  @ApiProperty({ type: [PopularTagResponse], description: '최근 30일 많이 쓰인 태그' })
  tags: PopularTagResponse[];
}

/** 내 활동 — 내가 쓴 댓글 */
export class MyCommentResponse {
  @ApiProperty({ example: 12 })
  id: number;

  @ApiProperty({ example: '좋은 정보 감사합니다!' })
  content: string;

  @ApiProperty({ example: 7 })
  postId: number;

  @ApiProperty({ example: '포토샵 독학 3개월 차' })
  postTitle: string;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;
}

export class MyCommentPageResponse {
  @ApiProperty({ type: [MyCommentResponse] })
  items: MyCommentResponse[];

  @ApiProperty({ example: 3 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 10 })
  pageSize: number;

  @ApiProperty({ example: 1 })
  totalPages: number;
}
