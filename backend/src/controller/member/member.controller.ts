import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { TalentService } from '../../service/talent/talent.service.js';
import { TalentSummaryResponse } from '../../domain/response/talent.response.js';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MemberService } from '../../service/member/member.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { OnboardingDTO, UpdateMemberDTO } from '../../domain/dto/member.dto.js';
import { MemberResponse } from '../../domain/response/member.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 회원 API — /api/members/*
 * 모든 API 는 로그인 필요, 대상은 항상 "토큰의 회원 ID" (URL 로 다른 회원 ID 를 받지 않음)
 */
@ApiTags('Members (회원)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('members')
export class MemberController {
  constructor(
    private readonly memberService: MemberService,
    private readonly talentService: TalentService,
  ) {}

  @ApiOperation({ summary: '내 프로필 수정', description: '이름·닉네임·자기소개를 수정합니다.' })
  @ApiWrappedResponse(200, '수정 완료', MemberResponse, '프로필이 수정되었습니다.')
  @ApiErrorResponse(400, '입력값 오류')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @ApiErrorResponse(409, '닉네임 중복', '이미 사용 중인 닉네임입니다.')
  @Patch('me')
  async updateMe(@CurrentMember() member: AuthMember, @Body() dto: UpdateMemberDTO) {
    return new ApiResponse(true, '프로필이 수정되었습니다.', await this.memberService.updateMe(member.id, dto));
  }

  @ApiOperation({ summary: '내가 등록한 재능', description: '비활성화된 재능도 포함합니다.' })
  @ApiWrappedResponse(200, '목록', TalentSummaryResponse)
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @Get('me/talents')
  async myTalents(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '내 재능 목록입니다.', await this.talentService.myTalents(member.id));
  }

  @ApiOperation({
    summary: '온보딩 저장',
    description: '관심 재능·제공 가능한 재능을 저장합니다. 보낸 항목은 전체 교체되며 onboardingCompleted 가 true 가 됩니다. (실제 재능 등록과는 별개)',
  })
  @ApiWrappedResponse(200, '저장 완료', MemberResponse, '관심 재능이 저장되었습니다.')
  @ApiErrorResponse(400, '알 수 없는 카테고리 등 입력값 오류')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @Patch('me/onboarding')
  async saveOnboarding(@CurrentMember() member: AuthMember, @Body() dto: OnboardingDTO) {
    return new ApiResponse(true, '관심 재능이 저장되었습니다.', await this.memberService.saveOnboarding(member.id, dto));
  }
}
