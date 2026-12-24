import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { PostService } from '../../service/community/post.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../module/auth/guard/optional-jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { CreatePostDTO, MyActivityQuery, PostListQuery, UpdatePostDTO } from '../../domain/dto/community.dto.js';
import {
  PostDetailResponse,
  PostEditResponse,
  PostImageResponse,
  PostPageResponse,
  PostSummaryResponse,
  ReviewableTradeListResponse,
} from '../../domain/response/community.response.js';
import { COMMUNITY_IMAGE_MAX_BYTES } from '../../config/community.constants.js';
import type { AuthMember } from '../../type/auth.type.js';
import { AttachFileDTO } from '../../domain/dto/upload.dto.js';
import type { UploadedImageFile } from '../../type/upload.type.js';

/**
 * 커뮤니티 게시글 API — /api/community/*
 * 목록·상세는 로그인 없이 열람 가능, 작성·수정·삭제·이미지는 로그인 필요 (작성자 = JWT 회원)
 */
@ApiTags('Community (커뮤니티 게시글)')
@Controller('community')
export class PostController {
  constructor(private readonly postService: PostService) {}

  @ApiOperation({ summary: '게시글 목록·검색', description: '삭제되지 않은 글만. q 는 제목·본문·닉네임·태그 검색. 로그인했다면 liked / bookmarked 가 채워집니다.' })
  @ApiWrappedResponse(200, '목록', PostPageResponse)
  @ApiErrorResponse(400, '검색어 오류', '검색어는 2자 이상 입력해 주세요.')
  @UseGuards(OptionalJwtAuthGuard)
  @Get('posts')
  async list(@Query() query: PostListQuery, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '게시글 목록입니다.', await this.postService.list(query, member?.id));
  }

  @ApiOperation({ summary: '후기를 쓸 수 있는 내 완료 거래', description: '본인이 참여한 COMPLETED 거래만. 교환 후기 인증에 사용합니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '목록', ReviewableTradeListResponse)
  @UseGuards(JwtAuthGuard)
  @Get('posts/reviewable-trades')
  async reviewableTrades(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '후기를 쓸 수 있는 거래입니다.', await this.postService.reviewableTrades(member.id));
  }

  @ApiOperation({ summary: '게시글 상세', description: '조회수는 같은 회원(비회원은 IP 해시) 기준 24시간에 1번 증가합니다. 작성자 본인 조회는 세지 않습니다.' })
  @ApiWrappedResponse(200, '상세', PostDetailResponse)
  @ApiErrorResponse(404, '없는 글', '게시글을 찾을 수 없어요.')
  @ApiErrorResponse(410, '삭제된 글', '삭제된 게시글이에요.')
  @UseGuards(OptionalJwtAuthGuard)
  @Get('posts/:id')
  async detail(@Param('id', ParseIntPipe) id: number, @Req() req: Request, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '게시글 상세입니다.', await this.postService.detail(id, { memberId: member?.id, ip: req.ip }));
  }

  @ApiOperation({ summary: '수정 화면용 게시글', description: '작성자 본인만. 연결된 후기 거래 id 를 포함합니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '수정용 상세', PostEditResponse)
  @ApiErrorResponse(403, '본인 글 아님', '본인이 작성한 글만 수정할 수 있어요.')
  @UseGuards(JwtAuthGuard)
  @Get('posts/:id/edit')
  async forEdit(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '수정할 게시글입니다.', await this.postService.forEdit(id, member.id));
  }

  @ApiOperation({ summary: '재능의 거래 인증 후기', description: '완료(COMPLETED)된 거래에 연결된 교환 후기 글. 비회원 조회 가능. 거래 id 는 응답에 없음' })
  @ApiWrappedResponse(200, '목록', PostPageResponse)
  @UseGuards(OptionalJwtAuthGuard)
  @Get('talents/:talentId/reviews')
  async talentReviews(@Param('talentId', ParseIntPipe) talentId: number, @Query() query: MyActivityQuery, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '거래 인증 후기입니다.', await this.postService.talentReviews(talentId, query, member?.id));
  }

  @ApiOperation({ summary: '관련 글', description: '같은 카테고리 또는 같은 태그의 최신 글 4개' })
  @ApiWrappedResponse(200, '관련 글', PostSummaryResponse)
  @UseGuards(OptionalJwtAuthGuard)
  @Get('posts/:id/related')
  async related(@Param('id', ParseIntPipe) id: number, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '관련 글입니다.', await this.postService.related(id, member?.id));
  }

  @ApiOperation({ summary: '게시글 작성', description: '작성자는 로그인 회원(JWT)으로 정해집니다. 10분에 5개까지. 이미지는 먼저 POST /community/images 로 올린 뒤 id 를 보냅니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(201, '작성 완료', PostDetailResponse, '게시글이 등록되었습니다.')
  @ApiErrorResponse(400, '입력 오류', '제목은 2~100자로 입력해 주세요.')
  @ApiErrorResponse(401, '로그인 필요', 'Unauthorized')
  @ApiErrorResponse(409, '후기 중복', '이 거래에는 이미 후기를 작성했어요.')
  @ApiErrorResponse(429, '작성 빈도 초과', '글을 너무 자주 작성하고 있어요. 잠시 후 다시 시도해 주세요.')
  @UseGuards(JwtAuthGuard)
  @Post('posts')
  async create(@Body() dto: CreatePostDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '게시글이 등록되었습니다.', await this.postService.create(member.id, dto));
  }

  @ApiOperation({ summary: '게시글 수정', description: '작성자 본인만. 보낸 항목만 바뀌며 tags·imageIds 는 보내면 전체 교체됩니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '수정 완료', PostDetailResponse, '게시글이 수정되었습니다.')
  @ApiErrorResponse(403, '본인 글 아님', '본인이 작성한 글만 수정·삭제할 수 있어요.')
  @ApiErrorResponse(410, '삭제된 글', '삭제된 게시글이에요.')
  @UseGuards(JwtAuthGuard)
  @Patch('posts/:id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePostDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '게시글이 수정되었습니다.', await this.postService.update(id, member.id, dto));
  }

  @ApiOperation({ summary: '게시글 삭제 (Soft Delete)', description: '작성자 본인만. 행은 남기고 deletedAt 을 기록합니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '삭제 완료', undefined, '게시글이 삭제되었습니다.')
  @ApiErrorResponse(403, '본인 글 아님', '본인이 작성한 글만 수정·삭제할 수 있어요.')
  @UseGuards(JwtAuthGuard)
  @Delete('posts/:id')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '게시글이 삭제되었습니다.', await this.postService.remove(id, member.id));
  }

  @ApiOperation({
    summary: '게시글·모임·챌린지 이미지 준비',
    description:
      'STEP 16: JSON { fileId } — 직접 업로드(purpose=COMMUNITY·GROUP·CHALLENGE) 후 complete 된 파일 연결 (권장). 하위 호환: multipart 의 image 필드. ' +
      '반환된 id 를 글 작성 시 imageIds(모임·챌린지는 imageId)로 보냅니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        { type: 'object', required: ['fileId'], properties: { fileId: { type: 'string', format: 'uuid', description: 'STEP 16 직접 업로드 후 complete 된 파일 ID (application/json)' } } },
        { type: 'object', required: ['image'], properties: { image: { type: 'string', format: 'binary', description: '하위 호환 — multipart/form-data' } } },
      ],
    },
  })
  @ApiWrappedResponse(201, '업로드 완료', PostImageResponse, '이미지가 업로드되었습니다.')
  @ApiErrorResponse(400, '형식 오류', 'JPG, PNG, WEBP 이미지만 업로드할 수 있어요.')
  @ApiErrorResponse(413, '용량 초과', 'File too large')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: COMMUNITY_IMAGE_MAX_BYTES, files: 1 } }))
  @Post('images')
  async uploadImage(@CurrentMember() member: AuthMember, @UploadedFile() file: UploadedImageFile | undefined, @Body() body: AttachFileDTO) {
    return new ApiResponse(true, '이미지가 업로드되었습니다.', await this.postService.uploadImage(member.id, file, body.fileId));
  }

  @ApiOperation({ summary: '첨부 전 이미지 삭제', description: '아직 글에 연결되지 않은 본인 이미지만' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '삭제 완료', undefined, '이미지가 삭제되었습니다.')
  @ApiErrorResponse(404, '대상 없음', '삭제할 수 있는 이미지가 없어요.')
  @UseGuards(JwtAuthGuard)
  @Delete('images/:id')
  async removeImage(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '이미지가 삭제되었습니다.', await this.postService.removeImage(id, member.id));
  }

  @ApiOperation({ summary: '내가 쓴 글', description: '내 활동 — 본인 글만 (삭제한 글 제외)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '목록', PostPageResponse)
  @UseGuards(JwtAuthGuard)
  @Get('me/posts')
  async myPosts(@Query() query: MyActivityQuery, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '내가 쓴 글입니다.', await this.postService.myPosts(member.id, query));
  }
}
