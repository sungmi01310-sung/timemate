import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PostCategory } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  POST_CONTENT_MAX,
  POST_CONTENT_MIN,
  POST_IMAGE_MAX,
  POST_PAGE_SIZE_MAX,
  POST_TAG_MAX,
  POST_TITLE_MAX,
  POST_TITLE_MIN,
  TAG_NAME_MAX,
  normalizeTag,
} from '../../config/community.constants.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** 태그: # 제거 · 공백 제거 · 소문자 · 빈 값/중복 제거 */
const toTags = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? [...new Set(value.map((v) => (typeof v === 'string' ? normalizeTag(v) : v)).filter((v) => v !== ''))]
    : value;

const TAG_PATTERN = /^[0-9a-z가-힣_]+$/;

/** POST /community/posts — 게시글 작성 (작성자는 JWT 로 결정, body 로 받지 않음) */
export class CreatePostDTO {
  @ApiProperty({ enum: PostCategory, example: PostCategory.FREE })
  @IsEnum(PostCategory, { message: '카테고리를 선택해 주세요.' })
  category: PostCategory;

  @ApiProperty({ example: '포토샵 독학 3개월 차, 이렇게 공부했어요', description: `제목 (${POST_TITLE_MIN}~${POST_TITLE_MAX}자)` })
  @Transform(trim)
  @IsString()
  @Length(POST_TITLE_MIN, POST_TITLE_MAX, { message: `제목은 ${POST_TITLE_MIN}~${POST_TITLE_MAX}자로 입력해 주세요.` })
  title: string;

  @ApiProperty({ example: '처음엔 레이어 개념도 몰랐는데 ...', description: `본문 (${POST_CONTENT_MIN}~${POST_CONTENT_MAX}자, 일반 텍스트)` })
  @Transform(trim)
  @IsString()
  @Length(POST_CONTENT_MIN, POST_CONTENT_MAX, { message: `본문은 ${POST_CONTENT_MIN}~${POST_CONTENT_MAX.toLocaleString()}자로 입력해 주세요.` })
  content: string;

  @ApiPropertyOptional({ type: [Number], example: [12, 13], description: `POST /community/images 로 올린 본인 이미지 id (순서 = 표시 순서, 최대 ${POST_IMAGE_MAX}장)` })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(POST_IMAGE_MAX, { message: `이미지는 최대 ${POST_IMAGE_MAX}장까지 첨부할 수 있어요.` })
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  imageIds?: number[];

  @ApiPropertyOptional({ type: [String], example: ['포토샵', '독학'], description: `태그 (최대 ${POST_TAG_MAX}개, 각 ${TAG_NAME_MAX}자 이내, 한글·영문·숫자·_ — 소문자로 저장)` })
  @IsOptional()
  @Transform(toTags)
  @IsArray()
  @ArrayMaxSize(POST_TAG_MAX, { message: `태그는 최대 ${POST_TAG_MAX}개까지 입력할 수 있어요.` })
  @IsString({ each: true })
  @MaxLength(TAG_NAME_MAX, { each: true, message: `태그는 ${TAG_NAME_MAX}자 이내로 입력해 주세요.` })
  @Matches(TAG_PATTERN, { each: true, message: '태그는 한글·영문·숫자·_ 만 사용할 수 있어요.' })
  tags?: string[];

  @ApiPropertyOptional({
    example: 31,
    nullable: true,
    description: '교환 후기(REVIEW) 인증용 — 내가 참여한 완료(COMPLETED) 거래. GET /community/posts/reviewable-trades 의 tradeId. 공개 응답에는 노출되지 않습니다.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  tradeId?: number | null;
}

/** PATCH /community/posts/:id — 보낸 항목만 수정 (imageIds·tags 는 보내면 전체 교체) */
export class UpdatePostDTO {
  @ApiPropertyOptional({ enum: PostCategory })
  @IsOptional()
  @IsEnum(PostCategory, { message: '카테고리를 선택해 주세요.' })
  category?: PostCategory;

  @ApiPropertyOptional({ example: '수정한 제목' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(POST_TITLE_MIN, POST_TITLE_MAX, { message: `제목은 ${POST_TITLE_MIN}~${POST_TITLE_MAX}자로 입력해 주세요.` })
  title?: string;

  @ApiPropertyOptional({ example: '수정한 본문입니다.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(POST_CONTENT_MIN, POST_CONTENT_MAX, { message: `본문은 ${POST_CONTENT_MIN}~${POST_CONTENT_MAX.toLocaleString()}자로 입력해 주세요.` })
  content?: string;

  @ApiPropertyOptional({ type: [Number], example: [12] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(POST_IMAGE_MAX, { message: `이미지는 최대 ${POST_IMAGE_MAX}장까지 첨부할 수 있어요.` })
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  imageIds?: number[];

  @ApiPropertyOptional({ type: [String], example: ['포토샵'] })
  @IsOptional()
  @Transform(toTags)
  @IsArray()
  @ArrayMaxSize(POST_TAG_MAX, { message: `태그는 최대 ${POST_TAG_MAX}개까지 입력할 수 있어요.` })
  @IsString({ each: true })
  @MaxLength(TAG_NAME_MAX, { each: true, message: `태그는 ${TAG_NAME_MAX}자 이내로 입력해 주세요.` })
  @Matches(TAG_PATTERN, { each: true, message: '태그는 한글·영문·숫자·_ 만 사용할 수 있어요.' })
  tags?: string[];

  @ApiPropertyOptional({ example: 31, nullable: true, description: 'null 이면 거래 인증 해제' })
  @IsOptional()
  @IsInt()
  @Min(1)
  tradeId?: number | null;
}

export const POST_SORTS = ['latest', 'popular', 'comments'] as const;
export const POST_PERIODS = ['all', 'day', 'week', 'month', 'year'] as const;

/** GET /community/posts — 목록·검색 */
export class PostListQuery {
  @ApiPropertyOptional({ example: '포토샵', description: '제목·본문·작성자 닉네임·태그에서 검색 (2~50자)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  q?: string;

  @ApiPropertyOptional({ enum: PostCategory })
  @IsOptional()
  @IsEnum(PostCategory)
  category?: PostCategory;

  @ApiPropertyOptional({ example: '포토샵', description: '태그 하나로 필터' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? normalizeTag(value) : value))
  @IsString()
  @MaxLength(TAG_NAME_MAX)
  tag?: string;

  @ApiPropertyOptional({ enum: POST_PERIODS, default: 'all', description: '작성 기간 (서버 시간 기준 최근 N일)' })
  @IsOptional()
  @IsIn(POST_PERIODS)
  period?: (typeof POST_PERIODS)[number];

  @ApiPropertyOptional({ enum: POST_SORTS, default: 'latest', description: 'popular = 좋아요 → 댓글 → 조회수 순' })
  @IsOptional()
  @IsIn(POST_SORTS)
  sort?: (typeof POST_SORTS)[number];

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @ApiPropertyOptional({ example: 10, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(POST_PAGE_SIZE_MAX)
  pageSize?: number;
}

/** GET /community/me/posts 등 내 활동 목록 */
export class MyActivityQuery {
  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @ApiPropertyOptional({ example: 10, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(POST_PAGE_SIZE_MAX)
  pageSize?: number;
}

/** POST /community/posts/:id/comments */
export class CreateCommentDTO {
  @ApiProperty({ example: '좋은 정보 감사합니다!', description: '1~1000자, 일반 텍스트' })
  @Transform(trim)
  @IsString()
  @Length(1, 1000, { message: '댓글은 1~1000자로 입력해 주세요.' })
  content: string;

  @ApiPropertyOptional({ example: 12, description: '대댓글이면 부모(최상위) 댓글 id' })
  @IsOptional()
  @IsInt()
  @Min(1)
  parentId?: number;
}

/** PATCH /community/comments/:id */
export class UpdateCommentDTO {
  @ApiProperty({ example: '수정한 댓글입니다.' })
  @Transform(trim)
  @IsString()
  @Length(1, 1000, { message: '댓글은 1~1000자로 입력해 주세요.' })
  content: string;
}

export class CommentListQuery extends MyActivityQuery {}

/** GET /community/me/groups — 마이페이지 커뮤니티 활동 (STEP 10) */
export class MyGroupQuery extends MyActivityQuery {
  @ApiPropertyOptional({ enum: ['OWNER', 'MEMBER'], description: 'OWNER 내가 만든 모임 / MEMBER 참여(신청 포함)한 모임 / 생략 시 전체' })
  @IsOptional()
  @IsIn(['OWNER', 'MEMBER'])
  role?: 'OWNER' | 'MEMBER';
}

/** GET /community/me/challenges — 마이페이지 커뮤니티 활동 (STEP 10) */
export class MyChallengeQuery extends MyActivityQuery {
  @ApiPropertyOptional({ enum: ['ONGOING', 'ENDED'], description: 'ONGOING 참여 중(종료일이 오늘 이후) / ENDED 기간이 끝난 챌린지 / 생략 시 전체' })
  @IsOptional()
  @IsIn(['ONGOING', 'ENDED'])
  state?: 'ONGOING' | 'ENDED';
}
