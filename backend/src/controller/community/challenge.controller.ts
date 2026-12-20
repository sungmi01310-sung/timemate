import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ChallengeService } from '../../service/community/challenge.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../module/auth/guard/optional-jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { ChallengeListQuery, CheckInDTO, CreateChallengeDTO } from '../../domain/dto/challenge.dto.js';
import { MyActivityQuery, MyChallengeQuery } from '../../domain/dto/community.dto.js';
import {
  ChallengeDetailResponse,
  ChallengePageResponse,
  CheckInPageResponse,
  CheckInResultResponse,
  MyChallengePageResponse,
} from '../../domain/response/challenge.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/** 성장 챌린지 API — 목록·상세·인증 피드는 비회원 가능, 만들기·참여·인증은 로그인 필요 */
@ApiTags('Community (성장 챌린지)')
@Controller('community')
export class ChallengeController {
  constructor(private readonly challengeService: ChallengeService) {}

  @ApiOperation({ summary: '챌린지 목록', description: 'status: active(예정+진행 중, 기본) / upcoming / ongoing / ended / all — 오늘(KST) 기준' })
  @ApiWrappedResponse(200, '목록', ChallengePageResponse)
  @Get('challenges')
  async list(@Query() query: ChallengeListQuery) {
    return new ApiResponse(true, '챌린지 목록입니다.', await this.challengeService.list(query));
  }

  @ApiOperation({ summary: '챌린지 상세', description: '참여 중이면 서버가 계산한 진행률(progress) 포함' })
  @ApiWrappedResponse(200, '상세', ChallengeDetailResponse)
  @ApiErrorResponse(404, '없음', '챌린지를 찾을 수 없어요.')
  @UseGuards(OptionalJwtAuthGuard)
  @Get('challenges/:id')
  async detail(@Param('id', ParseIntPipe) id: number, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '챌린지 상세입니다.', await this.challengeService.detail(id, member?.id));
  }

  @ApiOperation({ summary: '인증 피드', description: '참여자들의 인증 (닉네임·내용·사진·날짜만)' })
  @ApiWrappedResponse(200, '목록', CheckInPageResponse)
  @Get('challenges/:id/check-ins')
  async checkIns(@Param('id', ParseIntPipe) id: number, @Query() query: MyActivityQuery) {
    return new ApiResponse(true, '인증 목록입니다.', await this.challengeService.checkIns(id, query));
  }

  @ApiOperation({ summary: '챌린지 만들기', description: '로그인 회원 누구나. 목표 횟수 ≤ 기간 일수 (하루 1회 인증)' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(201, '생성', ChallengeDetailResponse, '챌린지를 만들었어요.')
  @UseGuards(JwtAuthGuard)
  @Post('challenges')
  async create(@Body() dto: CreateChallengeDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '챌린지를 만들었어요.', await this.challengeService.create(member.id, dto));
  }

  @ApiOperation({ summary: '챌린지 참여' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '참여', ChallengeDetailResponse, '챌린지에 참여했어요.')
  @ApiErrorResponse(409, '중복', '이미 참여 중인 챌린지예요.')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('challenges/:id/join')
  async join(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '챌린지에 참여했어요.', await this.challengeService.join(id, member.id));
  }

  @ApiOperation({ summary: '챌린지 그만두기', description: '인증 기록은 남고, 다시 참여하면 이어서 진행됩니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '탈퇴', ChallengeDetailResponse)
  @UseGuards(JwtAuthGuard)
  @Delete('challenges/:id/join')
  async withdraw(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '챌린지를 그만뒀어요.', await this.challengeService.withdraw(id, member.id));
  }

  @ApiOperation({ summary: '오늘의 인증', description: '하루 1회 (서버 KST 날짜 기준, 복합 UNIQUE). 기간 밖이면 400. 날짜는 보내지 않습니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(201, '인증 완료', CheckInResultResponse, '오늘의 인증을 남겼어요.')
  @ApiErrorResponse(400, '기간 밖·미참여', '챌린지 시작일부터 인증할 수 있어요.')
  @ApiErrorResponse(409, '중복 인증', '오늘은 이미 인증했어요. 내일 다시 만나요!')
  @UseGuards(JwtAuthGuard)
  @Post('challenges/:id/check-ins')
  async checkIn(@Param('id', ParseIntPipe) id: number, @Body() dto: CheckInDTO, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '오늘의 인증을 남겼어요.', await this.challengeService.checkIn(id, member.id, dto));
  }

  @ApiOperation({ summary: '내 챌린지', description: '내 활동 — 참여 중인 챌린지와 진행률' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '목록', MyChallengePageResponse)
  @UseGuards(JwtAuthGuard)
  @Get('me/challenges')
  async myChallenges(@Query() query: MyChallengeQuery, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '내 챌린지입니다.', await this.challengeService.myChallenges(member.id, query));
  }
}
