import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PROFILE_IMAGE_MAX_BYTES } from '../../config/member.constants.js';
import { AttachFileDTO } from '../../domain/dto/upload.dto.js';
import type { UploadedImageFile } from '../../type/upload.type.js';
import { TalentService } from '../../service/talent/talent.service.js';
import { TalentSummaryResponse } from '../../domain/response/talent.response.js';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { MemberService } from '../../service/member/member.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import {
  ApiErrorResponse,
  ApiWrappedResponse,
} from '../../common/swagger/api-wrapped-response.js';
import {
  OnboardingDTO,
  UpdateMemberDTO,
  UpdateProfileDTO,
  UpdateSettingsDTO,
} from '../../domain/dto/member.dto.js';
import {
  MemberResponse,
  MemberSettingsResponse,
} from '../../domain/response/member.response.js';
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

  @ApiOperation({
    summary: '계정 설정 조회',
    description:
      '이메일·공개 범위·알림 설정(서비스 내 알림 센터 기준)·마케팅 동의·로그인 중인 기기 수',
  })
  @ApiWrappedResponse(200, '조회 성공', MemberSettingsResponse)
  @ApiErrorResponse(401, '로그인 필요')
  @Get('me/settings')
  async settings(@CurrentMember() member: AuthMember) {
    return new ApiResponse(
      true,
      '계정 설정을 불러왔어요.',
      await this.memberService.getSettings(member.id),
    );
  }

  @ApiOperation({
    summary: '계정 설정 수정',
    description:
      '보낸 항목만 바뀝니다. 알림 설정은 서비스 내 알림 센터 생성 여부에 적용됩니다(이메일·푸시 발송 없음).',
  })
  @ApiWrappedResponse(
    200,
    '저장 완료',
    MemberSettingsResponse,
    '설정을 저장했어요.',
  )
  @ApiErrorResponse(400, '입력값 오류')
  @ApiErrorResponse(401, '로그인 필요')
  @Patch('me/settings')
  async updateSettings(
    @CurrentMember() member: AuthMember,
    @Body() dto: UpdateSettingsDTO,
  ) {
    return new ApiResponse(
      true,
      '설정을 저장했어요.',
      await this.memberService.updateSettings(member.id, dto),
    );
  }

  @ApiOperation({
    summary: '내 프로필 수정',
    description: '이름·닉네임·자기소개를 수정합니다.',
  })
  @ApiWrappedResponse(
    200,
    '수정 완료',
    MemberResponse,
    '프로필이 수정되었습니다.',
  )
  @ApiErrorResponse(400, '입력값 오류')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @ApiErrorResponse(409, '닉네임 중복', '이미 사용 중인 닉네임입니다.')
  @Patch('me')
  async updateMe(
    @CurrentMember() member: AuthMember,
    @Body() dto: UpdateMemberDTO,
  ) {
    return new ApiResponse(
      true,
      '프로필이 수정되었습니다.',
      await this.memberService.updateMe(member.id, dto),
    );
  }

  @ApiOperation({
    summary: '프로필 관리 (마이페이지)',
    description:
      '닉네임·한 줄 소개·자기소개·관심/제공/배우고 싶은 재능·키워드·지역·선호 방식을 보낸 값으로 전체 교체합니다.',
  })
  @ApiWrappedResponse(
    200,
    '저장 완료',
    MemberResponse,
    '프로필이 저장되었습니다.',
  )
  @ApiErrorResponse(400, '입력값 오류')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @ApiErrorResponse(409, '닉네임 중복', '이미 사용 중인 닉네임입니다.')
  @Patch('me/profile')
  async updateProfile(
    @CurrentMember() member: AuthMember,
    @Body() dto: UpdateProfileDTO,
  ) {
    return new ApiResponse(
      true,
      '프로필이 저장되었습니다.',
      await this.memberService.updateProfile(member.id, dto),
    );
  }

  @ApiOperation({
    summary: '프로필 이미지 업로드·교체',
    description:
      'STEP 16: JSON { fileId } — POST /uploads/presigned-url(purpose=PROFILE) → 업로드 → complete 후 연결 (권장). ' +
      '하위 호환: multipart/form-data 의 image 필드. 두 방식 모두 서버가 디코딩·재인코딩(WEBP, EXIF 제거)한 이미지만 저장합니다.',
  })
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        { type: 'object', required: ['fileId'], properties: { fileId: { type: 'string', format: 'uuid', description: 'STEP 16 직접 업로드 후 complete 된 파일 ID (application/json)' } } },
        { type: 'object', required: ['image'], properties: { image: { type: 'string', format: 'binary', description: '하위 호환 — multipart/form-data' } } },
      ],
    },
  })
  @ApiWrappedResponse(
    200,
    '업로드 완료',
    MemberResponse,
    '프로필 이미지가 저장되었습니다.',
  )
  @ApiErrorResponse(
    400,
    '형식 오류',
    'JPG, PNG, WEBP 이미지만 업로드할 수 있어요.',
  )
  @ApiErrorResponse(413, '용량 초과', 'File too large')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: PROFILE_IMAGE_MAX_BYTES, files: 1 },
    }),
  )
  @Put('me/profile-image')
  async uploadProfileImage(
    @CurrentMember() member: AuthMember,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Body() body: AttachFileDTO,
  ) {
    return new ApiResponse(
      true,
      '프로필 이미지가 저장되었습니다.',
      await this.memberService.replaceProfileImage(member.id, file, body.fileId),
    );
  }

  @ApiOperation({ summary: '프로필 이미지 삭제 (기본 아바타로)' })
  @ApiWrappedResponse(
    200,
    '삭제 완료',
    MemberResponse,
    '프로필 이미지가 삭제되었습니다.',
  )
  @Delete('me/profile-image')
  async removeProfileImage(@CurrentMember() member: AuthMember) {
    return new ApiResponse(
      true,
      '프로필 이미지가 삭제되었습니다.',
      await this.memberService.removeProfileImage(member.id),
    );
  }

  @ApiOperation({
    summary: '내가 등록한 재능',
    description: '비활성화된 재능도 포함합니다.',
  })
  @ApiWrappedResponse(200, '목록', TalentSummaryResponse)
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @Get('me/talents')
  async myTalents(@CurrentMember() member: AuthMember) {
    return new ApiResponse(
      true,
      '내 재능 목록입니다.',
      await this.talentService.myTalents(member.id),
    );
  }

  @ApiOperation({
    summary: '온보딩 저장',
    description:
      '관심 재능·제공 가능한 재능을 저장합니다. 보낸 항목은 전체 교체되며 onboardingCompleted 가 true 가 됩니다. (실제 재능 등록과는 별개)',
  })
  @ApiWrappedResponse(
    200,
    '저장 완료',
    MemberResponse,
    '관심 재능이 저장되었습니다.',
  )
  @ApiErrorResponse(400, '알 수 없는 카테고리 등 입력값 오류')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @Patch('me/onboarding')
  async saveOnboarding(
    @CurrentMember() member: AuthMember,
    @Body() dto: OnboardingDTO,
  ) {
    return new ApiResponse(
      true,
      '관심 재능이 저장되었습니다.',
      await this.memberService.saveOnboarding(member.id, dto),
    );
  }
}
