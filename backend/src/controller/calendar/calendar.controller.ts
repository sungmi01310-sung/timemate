import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CalendarService } from '../../service/calendar/calendar.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { CalendarRangeQuery, PersonalEventDTO } from '../../domain/dto/calendar.dto.js';
import { CalendarRangeResponse, PersonalEventSaveResponse } from '../../domain/response/calendar.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 통합 캘린더 API — /api/calendar/me/*
 * 대상은 항상 JWT 의 회원 본인. 수정·삭제는 개인 일정(personal-events)만 가능하다.
 */
@ApiTags('Calendar (통합 캘린더)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
@Controller('calendar/me')
export class CalendarController {
  constructor(private readonly calendarService: CalendarService) {}

  @ApiOperation({ summary: '내 일정 (기간 조회)', description: '재능 교환 예약·참여 모임·참여 챌린지·개인 일정. KST 날짜 범위, 최대 62일' })
  @ApiWrappedResponse(200, '일정', CalendarRangeResponse)
  @ApiErrorResponse(400, '기간 오류')
  @Get()
  async range(@CurrentMember() member: AuthMember, @Query() query: CalendarRangeQuery) {
    return new ApiResponse(true, '일정입니다.', await this.calendarService.range(member.id, query));
  }

  @ApiOperation({ summary: '개인 일정 추가', description: '겹치는 일정이 있으면 overlaps 로 알려 주지만 저장은 막지 않습니다.' })
  @ApiWrappedResponse(201, '추가됨', PersonalEventSaveResponse, '일정이 추가되었습니다.')
  @ApiErrorResponse(400, '입력 오류')
  @Post('personal-events')
  async create(@CurrentMember() member: AuthMember, @Body() dto: PersonalEventDTO) {
    return new ApiResponse(true, '일정이 추가되었습니다.', await this.calendarService.createPersonal(member.id, dto));
  }

  @ApiOperation({ summary: '개인 일정 수정', description: '본인의 개인 일정만. 전체 값을 보냅니다.' })
  @ApiWrappedResponse(200, '수정됨', PersonalEventSaveResponse, '일정이 수정되었습니다.')
  @ApiErrorResponse(404, '없는 일정 (남의 일정 포함)', '일정을 찾을 수 없습니다.')
  @Patch('personal-events/:id')
  async update(@CurrentMember() member: AuthMember, @Param('id', ParseIntPipe) id: number, @Body() dto: PersonalEventDTO) {
    return new ApiResponse(true, '일정이 수정되었습니다.', await this.calendarService.updatePersonal(member.id, id, dto));
  }

  @ApiOperation({ summary: '개인 일정 삭제', description: '본인의 개인 일정만. 재능 교환 예약은 이 API 로 지울 수 없습니다.' })
  @ApiWrappedResponse(200, '삭제됨', undefined, '일정이 삭제되었습니다.')
  @ApiErrorResponse(404, '없는 일정 (남의 일정 포함)', '일정을 찾을 수 없습니다.')
  @HttpCode(200)
  @Delete('personal-events/:id')
  async remove(@CurrentMember() member: AuthMember, @Param('id', ParseIntPipe) id: number) {
    return new ApiResponse(true, '일정이 삭제되었습니다.', await this.calendarService.deletePersonal(member.id, id));
  }
}
