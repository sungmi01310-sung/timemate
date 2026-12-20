import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StatisticsService } from '../../service/statistics/statistics.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { StatisticsQuery } from '../../domain/dto/statistics.dto.js';
import {
  PublicSummaryResponse,
  StatActivityResponse,
  StatCategoriesResponse,
  StatCommunityResponse,
  StatSummaryResponse,
  StatTradesResponse,
  StatWalletResponse,
} from '../../domain/response/statistics.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 통계 API — /api/statistics/* (STEP 11)
 * - /me/*: 로그인 회원 본인 통계만 (회원 ID 는 토큰에서만). 서버에서 묶음별로 집계한 숫자만 준다.
 * - /public/summary: 서비스 전체 합계 4개 (로그인 불필요, 개인 정보 없음, 10분 캐시)
 * 관리자 통계 API 는 없다 (관리자 권한 구조가 아직 없음).
 */
@ApiTags('Statistics (통계)')
@Controller('statistics')
export class StatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}

  @ApiOperation({ summary: '공개 통계 (메인 페이지)', description: '활동 회원 수 · 완료된 교환 시간 · 완료된 교환 수 · 공개 중인 재능 수. 최대 10분 캐시.' })
  @ApiWrappedResponse(200, '공개 통계', PublicSummaryResponse)
  @Get('public/summary')
  async publicSummary() {
    return new ApiResponse(true, '공개 통계입니다.', await this.statisticsService.publicSummary());
  }

  @ApiOperation({ summary: '내 성장 요약', description: '기간 합계 + 연속 활동 + 배지(가입 후 전체 기록으로 계산, 코인 지급 없음)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiWrappedResponse(200, '요약', StatSummaryResponse)
  @ApiErrorResponse(400, '기간 오류')
  @ApiErrorResponse(401, '로그인 필요')
  @Get('me/summary')
  async summary(@CurrentMember() member: AuthMember, @Query() q: StatisticsQuery) {
    return new ApiResponse(true, '성장 요약입니다.', await this.statisticsService.summary(member.id, q));
  }

  @ApiOperation({ summary: '내 거래 시간 추이', description: '정산 완료 거래만. 제공·배운 시간을 묶음(일·주·월)별로' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiWrappedResponse(200, '거래 통계', StatTradesResponse)
  @ApiErrorResponse(400, '기간 오류')
  @ApiErrorResponse(401, '로그인 필요')
  @Get('me/trades')
  async trades(@CurrentMember() member: AuthMember, @Query() q: StatisticsQuery) {
    return new ApiResponse(true, '거래 통계입니다.', await this.statisticsService.trades(member.id, q));
  }

  @ApiOperation({ summary: '내 Time Coin 흐름', description: '정산 적립·사용만 (잠금·반환·초기 지급은 실적에서 제외)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiWrappedResponse(200, '코인 통계', StatWalletResponse)
  @ApiErrorResponse(400, '기간 오류')
  @ApiErrorResponse(401, '로그인 필요')
  @Get('me/wallet')
  async wallet(@CurrentMember() member: AuthMember, @Query() q: StatisticsQuery) {
    return new ApiResponse(true, 'Time Coin 통계입니다.', await this.statisticsService.wallet(member.id, q));
  }

  @ApiOperation({ summary: '내 분야별 교환 시간' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiWrappedResponse(200, '분야별 통계', StatCategoriesResponse)
  @ApiErrorResponse(400, '기간 오류')
  @ApiErrorResponse(401, '로그인 필요')
  @Get('me/categories')
  async categories(@CurrentMember() member: AuthMember, @Query() q: StatisticsQuery) {
    return new ApiResponse(true, '분야별 통계입니다.', await this.statisticsService.categories(member.id, q));
  }

  @ApiOperation({ summary: '내 커뮤니티·챌린지 활동' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiWrappedResponse(200, '커뮤니티 통계', StatCommunityResponse)
  @ApiErrorResponse(400, '기간 오류')
  @ApiErrorResponse(401, '로그인 필요')
  @Get('me/community')
  async community(@CurrentMember() member: AuthMember, @Query() q: StatisticsQuery) {
    return new ApiResponse(true, '커뮤니티 통계입니다.', await this.statisticsService.community(member.id, q));
  }

  @ApiOperation({ summary: '내 활동 히트맵', description: '최근 53주 날짜별 성장 활동 수 (거래 완료·인증·글·댓글). 로그인 횟수는 세지 않습니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiWrappedResponse(200, '히트맵', StatActivityResponse)
  @ApiErrorResponse(401, '로그인 필요')
  @Get('me/activity')
  async activity(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '활동 기록입니다.', await this.statisticsService.activity(member.id));
  }
}
