import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CommentService } from '../../service/community/comment.service.js';
import { ReactionService } from '../../service/community/reaction.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../module/auth/guard/optional-jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { CommentListQuery, CreateCommentDTO, MyActivityQuery, UpdateCommentDTO } from '../../domain/dto/community.dto.js';
import { CommentPageResponse, CommentResponse, LikeResultResponse, MyCommentPageResponse } from '../../domain/response/community.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/** 댓글 API — 목록은 비회원 가능, 작성·수정·삭제·좋아요는 로그인 필요 */
@ApiTags('Community (댓글)')
@Controller('community')
export class CommentController {
  constructor(
    private readonly commentService: CommentService,
    private readonly reactionService: ReactionService,
  ) {}

  @ApiOperation({ summary: '댓글 목록', description: '최상위 댓글 페이지 + 각 댓글의 답글. 삭제된 부모 댓글은 답글이 남아 있으면 deleted=true 로 자리만 표시합니다.' })
  @ApiWrappedResponse(200, '목록', CommentPageResponse)
  @ApiErrorResponse(410, '삭제된 글', '삭제된 게시글이에요.')
  @UseGuards(OptionalJwtAuthGuard)
  @Get('posts/:id/comments')
  async list(@Param('id', ParseIntPipe) id: number, @Query() query: CommentListQuery, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '댓글 목록입니다.', await this.commentService.list(id, query, member?.id));
  }

  @ApiOperation({ summary: '댓글·답글 작성', description: 'parentId 가 있으면 답글 (1단계만). 10분에 20개까지.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(201, '작성 완료', CommentResponse, '댓글이 등록되었습니다.')
  @ApiErrorResponse(400, '답글 불가', '삭제된 댓글에는 답글을 달 수 없어요.')
  @ApiErrorResponse(429, '빈도 초과', '댓글을 너무 자주 작성하고 있어요. 잠시 후 다시 시도해 주세요.')
  @UseGuards(JwtAuthGuard)
  @Post('posts/:id/comments')
  async create(@Param('id', ParseIntPipe) id: number, @Body() dto: CreateCommentDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '댓글이 등록되었습니다.', await this.commentService.create(id, member.id, dto));
  }

  @ApiOperation({ summary: '댓글 수정', description: '작성자 본인만' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '수정 완료', CommentResponse, '댓글이 수정되었습니다.')
  @ApiErrorResponse(403, '본인 댓글 아님', '본인이 작성한 댓글만 수정·삭제할 수 있어요.')
  @UseGuards(JwtAuthGuard)
  @Patch('comments/:id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateCommentDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '댓글이 수정되었습니다.', await this.commentService.update(id, member.id, dto));
  }

  @ApiOperation({ summary: '댓글 삭제 (Soft Delete)', description: '작성자 본인만' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '삭제 완료', undefined, '댓글이 삭제되었습니다.')
  @UseGuards(JwtAuthGuard)
  @Delete('comments/:id')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '댓글이 삭제되었습니다.', await this.commentService.remove(id, member.id));
  }

  @ApiOperation({ summary: '댓글 좋아요', description: '이미 눌렀으면 그대로 (멱등)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '좋아요', LikeResultResponse)
  @UseGuards(JwtAuthGuard)
  @Put('comments/:id/like')
  async like(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '좋아요를 눌렀어요.', await this.reactionService.likeComment(id, member.id));
  }

  @ApiOperation({ summary: '댓글 좋아요 취소' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '취소', LikeResultResponse)
  @UseGuards(JwtAuthGuard)
  @Delete('comments/:id/like')
  async unlike(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '좋아요를 취소했어요.', await this.reactionService.unlikeComment(id, member.id));
  }

  @ApiOperation({ summary: '내가 쓴 댓글', description: '내 활동 — 본인 댓글만' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '목록', MyCommentPageResponse)
  @UseGuards(JwtAuthGuard)
  @Get('me/comments')
  async myComments(@Query() query: MyActivityQuery, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '내가 쓴 댓글입니다.', await this.commentService.myComments(member.id, query));
  }
}
