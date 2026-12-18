import { Controller, Delete, Get, Param, ParseIntPipe, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReactionService } from '../../service/community/reaction.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { MyActivityQuery } from '../../domain/dto/community.dto.js';
import { BookmarkResultResponse, CommunityPopularResponse, LikeResultResponse, PostPageResponse } from '../../domain/response/community.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 좋아요 · 북마크 · 인기 API
 * PUT = 누르기, DELETE = 취소 (둘 다 멱등 → 빠른 연속 클릭·재시도에도 수가 어긋나지 않음)
 */
@ApiTags('Community (좋아요·북마크·인기)')
@Controller('community')
export class ReactionController {
  constructor(private readonly reactionService: ReactionService) {}

  @ApiOperation({ summary: '인기 글 TOP5 · 인기 태그', description: 'MySQL 에서 계산한 결과를 Redis 에 5분 캐시합니다. Redis 장애 시 MySQL 에서 바로 계산합니다.' })
  @ApiWrappedResponse(200, '인기', CommunityPopularResponse)
  @Get('popular')
  async popular() {
    return new ApiResponse(true, '인기 글과 태그입니다.', await this.reactionService.popular());
  }

  @ApiOperation({ summary: '게시글 좋아요', description: '복합 UNIQUE(postId, memberId) 로 중복 방지. 응답 likeCount 는 서버 기준 값.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '좋아요', LikeResultResponse)
  @ApiErrorResponse(410, '삭제된 글', '삭제된 게시글이에요.')
  @UseGuards(JwtAuthGuard)
  @Put('posts/:id/like')
  async like(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '좋아요를 눌렀어요.', await this.reactionService.likePost(id, member.id));
  }

  @ApiOperation({ summary: '게시글 좋아요 취소' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '취소', LikeResultResponse)
  @UseGuards(JwtAuthGuard)
  @Delete('posts/:id/like')
  async unlike(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '좋아요를 취소했어요.', await this.reactionService.unlikePost(id, member.id));
  }

  @ApiOperation({ summary: '북마크' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '북마크', BookmarkResultResponse)
  @UseGuards(JwtAuthGuard)
  @Put('posts/:id/bookmark')
  async bookmark(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '북마크에 저장했어요.', await this.reactionService.bookmark(id, member.id));
  }

  @ApiOperation({ summary: '북마크 해제' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '해제', BookmarkResultResponse)
  @UseGuards(JwtAuthGuard)
  @Delete('posts/:id/bookmark')
  async unbookmark(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '북마크를 해제했어요.', await this.reactionService.unbookmark(id, member.id));
  }

  @ApiOperation({ summary: '내 북마크', description: '본인 북마크만 조회 (다른 회원의 북마크를 조회하는 API 는 없음)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '목록', PostPageResponse)
  @UseGuards(JwtAuthGuard)
  @Get('me/bookmarks')
  async myBookmarks(@Query() query: MyActivityQuery, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '내 북마크입니다.', await this.reactionService.myBookmarks(member.id, query));
  }
}
