import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReportService } from '../../service/community/report.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { CreateReportDTO } from '../../domain/dto/report.dto.js';
import { ReportResultResponse } from '../../domain/response/report.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/** 신고 접수 API — 조회·처리 API 는 관리자 권한 검증 도입 전까지 제공하지 않는다 */
@ApiTags('Community (신고)')
@Controller('community')
export class ReportController {
  constructor(private readonly reportService: ReportService) {}

  @ApiOperation({ summary: '게시글·댓글 신고', description: '본인 글은 신고 불가. 같은 대상 중복 신고 409. 24시간 10건까지. 자동 삭제 없음.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(201, '접수', ReportResultResponse, '신고가 접수되었어요.')
  @ApiErrorResponse(404, '대상 없음', '신고할 대상을 찾을 수 없어요.')
  @ApiErrorResponse(409, '중복 신고', '이미 신고한 대상이에요.')
  @ApiErrorResponse(429, '과다 신고', '신고는 하루에 최대 10건까지 할 수 있어요.')
  @UseGuards(JwtAuthGuard)
  @Post('reports')
  async create(@Body() dto: CreateReportDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '신고가 접수되었어요. 검토 후 조치할게요.', await this.reportService.create(member.id, dto));
  }
}
