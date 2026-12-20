import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DashboardService } from '../../service/dashboard/dashboard.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { ActivitySummaryQuery } from '../../domain/dto/dashboard.dto.js';
import { ActivitySummaryResponse, DashboardResponse } from '../../domain/response/dashboard.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 개인 대시보드 API — /api/members/me/dashboard, /api/members/me/activity-summary
 * 대상은 항상 JWT 의 회원 본인 (URL·쿼리로 회원 ID 를 받지 않는다)
 */
@ApiTags('Members (회원)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
@Controller('members/me')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @ApiOperation({ summary: '내 대시보드', description: '코인 요약·활동 요약·다가오는 일정·진행 중인 거래·최근 활동을 한 번에' })
  @ApiWrappedResponse(200, '대시보드', DashboardResponse)
  @Get('dashboard')
  async dashboard(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '대시보드입니다.', await this.dashboardService.dashboard(member.id));
  }

  @ApiOperation({ summary: '성장 기록 (기간별)', description: 'period=7d|30d|90d. 날짜별 적립·사용과 기간 내 완료 거래·인증·글 수' })
  @ApiWrappedResponse(200, '성장 기록', ActivitySummaryResponse)
  @ApiErrorResponse(400, '기간 값 오류')
  @Get('activity-summary')
  async activitySummary(@CurrentMember() member: AuthMember, @Query() query: ActivitySummaryQuery) {
    return new ApiResponse(true, '성장 기록입니다.', await this.dashboardService.activitySummary(member.id, query));
  }
}
