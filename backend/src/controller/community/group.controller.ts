import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GroupService } from '../../service/community/group.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../module/auth/guard/optional-jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { CreateGroupDTO, GroupListQuery, JoinGroupDTO, UpdateGroupDTO } from '../../domain/dto/group.dto.js';
import { MyActivityQuery } from '../../domain/dto/community.dto.js';
import { GroupDetailResponse, GroupPageResponse, MyGroupPageResponse } from '../../domain/response/group.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 스터디·모임 API — /api/community/groups/*
 * 목록·상세는 비회원 가능, 만들기·참여·관리는 로그인 필요. 모임장 권한은 서버가 매번 확인.
 */
@ApiTags('Community (스터디·모임)')
@Controller('community')
export class GroupController {
  constructor(private readonly groupService: GroupService) {}

  @ApiOperation({ summary: '모임 목록', description: 'status=recruiting 이면 지금 참여 가능한 모임(모집 중·마감일 전)만, 마감 임박순' })
  @ApiWrappedResponse(200, '목록', GroupPageResponse)
  @Get('groups')
  async list(@Query() query: GroupListQuery) {
    return new ApiResponse(true, '모임 목록입니다.', await this.groupService.list(query));
  }

  @ApiOperation({ summary: '모임 상세', description: '참여 확정 멤버(닉네임만)와 내 참여 상태. 신청자 목록·한마디는 모임장에게만.' })
  @ApiWrappedResponse(200, '상세', GroupDetailResponse)
  @ApiErrorResponse(404, '없는 모임', '모임을 찾을 수 없어요.')
  @UseGuards(OptionalJwtAuthGuard)
  @Get('groups/:id')
  async detail(@Param('id', ParseIntPipe) id: number, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '모임 상세입니다.', await this.groupService.detail(id, member?.id));
  }

  @ApiOperation({ summary: '모임 만들기', description: '모임장 = 로그인 회원, 정원에 모임장 포함. 날짜는 KST: 오늘 ≤ 모집 마감 ≤ 시작 ≤ 종료.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(201, '생성', GroupDetailResponse, '모임을 만들었어요.')
  @ApiErrorResponse(400, '입력 오류', '모집 마감일은 시작일 이전이어야 해요.')
  @UseGuards(JwtAuthGuard)
  @Post('groups')
  async create(@Body() dto: CreateGroupDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '모임을 만들었어요.', await this.groupService.create(member.id, dto));
  }

  @ApiOperation({ summary: '모임 수정 (모임장)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '수정', GroupDetailResponse, '모임 정보를 수정했어요.')
  @ApiErrorResponse(403, '모임장 아님', '모임장만 할 수 있어요.')
  @UseGuards(JwtAuthGuard)
  @Patch('groups/:id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateGroupDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '모임 정보를 수정했어요.', await this.groupService.update(id, member.id, dto));
  }

  @ApiOperation({ summary: '참여 신청', description: '즉시 참여 모임은 바로 참여(자리 있을 때만), 승인제는 대기. 모임 행 잠금 + 인원 재확인으로 정원 초과 방지.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '신청 완료')
  @ApiErrorResponse(409, '정원·중복·마감', '정원이 가득 찼어요.')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('groups/:id/join')
  async join(@Param('id', ParseIntPipe) id: number, @Body() dto: JoinGroupDTO, @CurrentMember() member: AuthMember) {
    const r = await this.groupService.join(id, member.id, dto);
    return new ApiResponse(true, r.status === 'APPROVED' ? '모임에 참여했어요.' : '참여 신청을 보냈어요.', { groupId: r.groupId, status: r.status });
  }

  @ApiOperation({ summary: '신청 취소 / 모임 나가기', description: '대기 중이면 신청 취소, 참여 중이면 나가기. 모임장은 불가.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '완료')
  @UseGuards(JwtAuthGuard)
  @Delete('groups/:id/join')
  async leave(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    const r = await this.groupService.leave(id, member.id);
    return new ApiResponse(true, r.previous === 'PENDING' ? '참여 신청을 취소했어요.' : '모임에서 나갔어요.', { groupId: r.groupId, status: r.status });
  }

  @ApiOperation({ summary: '신청 수락 (모임장)', description: '잠금 후 정원 재확인' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '수락')
  @ApiErrorResponse(409, '정원 초과', '정원이 가득 차서 더 수락할 수 없어요.')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('groups/:id/members/:memberId/approve')
  async approve(@Param('id', ParseIntPipe) id: number, @Param('memberId', ParseIntPipe) memberId: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '참여 신청을 수락했어요.', await this.groupService.approve(id, member.id, memberId));
  }

  @ApiOperation({ summary: '신청 거절 (모임장)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '거절')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('groups/:id/members/:memberId/reject')
  async reject(@Param('id', ParseIntPipe) id: number, @Param('memberId', ParseIntPipe) memberId: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '참여 신청을 거절했어요.', await this.groupService.reject(id, member.id, memberId));
  }

  @ApiOperation({ summary: '모집 마감 (모임장)', description: '대기 중인 신청은 거절 처리됩니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '마감')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('groups/:id/close')
  async close(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '모집을 마감했어요.', await this.groupService.close(id, member.id));
  }

  @ApiOperation({ summary: '모임 종료 (모임장)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '종료')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('groups/:id/complete')
  async complete(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '모임을 종료했어요.', await this.groupService.complete(id, member.id));
  }

  @ApiOperation({ summary: '내 모임', description: '내 활동 — 모임장·참여 중·신청 중인 모임' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '목록', MyGroupPageResponse)
  @UseGuards(JwtAuthGuard)
  @Get('me/groups')
  async myGroups(@Query() query: MyActivityQuery, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '내 모임입니다.', await this.groupService.myGroups(member.id, query));
  }
}
