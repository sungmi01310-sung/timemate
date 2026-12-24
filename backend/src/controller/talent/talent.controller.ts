import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { TalentService } from '../../service/talent/talent.service.js';
import { TalentBookmarkService } from '../../service/talent/talent-bookmark.service.js';
import { MyActivityQuery } from '../../domain/dto/community.dto.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../module/auth/guard/optional-jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { AvailabilityQuery, CreateTalentDTO, TalentSearchQuery, TalentStatusDTO, UpdateTalentDTO } from '../../domain/dto/talent.dto.js';
import {
  RegionListResponse,
  TalentAvailabilityResponse,
  TalentDetailResponse,
  TalentPageResponse,
  SavedTalentPageResponse,
  TalentBookmarkIdsResponse,
  TalentBookmarkStateResponse,
} from '../../domain/response/talent.response.js';
import { TALENT_IMAGE_MAX_BYTES } from '../../config/booking.constants.js';
import type { AuthMember } from '../../type/auth.type.js';
import { AttachFileDTO } from '../../domain/dto/upload.dto.js';
import type { UploadedImageFile } from '../../type/upload.type.js';

/**
 * 재능 API — /api/talents/*
 * 조회는 로그인 없이 가능, 등록·수정·이미지·비활성화는 로그인 + 본인 재능만
 */
@ApiTags('Talents (재능)')
@Controller('talents')
export class TalentController {
  constructor(
    private readonly talentService: TalentService,
    private readonly bookmarkService: TalentBookmarkService,
  ) {}

  @ApiOperation({ summary: '재능 검색·목록', description: '공개(ACTIVE) 재능만 조회합니다. rating 정렬은 평점 데이터가 없어 최신순으로 대체됩니다.' })
  @ApiWrappedResponse(200, '목록', TalentPageResponse)
  @Get()
  async search(@Query() query: TalentSearchQuery) {
    return new ApiResponse(true, '재능 목록입니다.', await this.talentService.search(query));
  }

  @ApiOperation({ summary: '오프라인 진행 지역 목록', description: '등록된 공개 재능의 지역 목록 (필터용)' })
  @ApiWrappedResponse(200, '지역 목록', RegionListResponse)
  @Get('regions')
  async regions() {
    return new ApiResponse(true, '지역 목록입니다.', await this.talentService.regions());
  }

  @ApiOperation({ summary: '재능 등록', description: '필요 코인은 서버가 durationMinutes / 60 으로 계산합니다. 이미지는 등록 후 PUT /talents/:id/image 로 업로드합니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(201, '등록 완료', TalentDetailResponse, '재능이 등록되었습니다.')
  @ApiErrorResponse(400, '입력값 오류', '오프라인 진행 시 지역을 입력해 주세요.')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @UseGuards(JwtAuthGuard)
  @Post()
  async create(@CurrentMember() member: AuthMember, @Body() dto: CreateTalentDTO) {
    return new ApiResponse(true, '재능이 등록되었습니다.', await this.talentService.create(member.id, dto));
  }

  @ApiOperation({ summary: '저장한 재능 목록', description: '마이페이지 저장한 콘텐츠. 지금 공개 중인 재능만, 최근 저장 순.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '목록', SavedTalentPageResponse)
  @ApiErrorResponse(401, '로그인 필요')
  @UseGuards(JwtAuthGuard)
  @Get('bookmarks')
  async bookmarks(@CurrentMember() member: AuthMember, @Query() query: MyActivityQuery) {
    return new ApiResponse(true, '저장한 재능입니다.', await this.bookmarkService.list(member.id, query));
  }

  @ApiOperation({ summary: '저장한 재능 id', description: '목록 카드의 하트 표시용' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, 'id 목록', TalentBookmarkIdsResponse)
  @ApiErrorResponse(401, '로그인 필요')
  @UseGuards(JwtAuthGuard)
  @Get('bookmarks/ids')
  async bookmarkIds(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '저장한 재능 id 입니다.', await this.bookmarkService.ids(member.id));
  }

  @ApiOperation({ summary: '재능 저장', description: '공개 중인 다른 회원의 재능만 저장할 수 있어요. 여러 번 호출해도 한 번만 저장됩니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '저장 완료', TalentBookmarkStateResponse, '관심 재능에 저장했어요.')
  @ApiErrorResponse(400, '내 재능')
  @ApiErrorResponse(401, '로그인 필요')
  @ApiErrorResponse(404, '없는 재능')
  @UseGuards(JwtAuthGuard)
  @Put(':id/bookmark')
  async bookmark(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '관심 재능에 저장했어요.', await this.bookmarkService.add(member.id, id));
  }

  @ApiOperation({ summary: '재능 저장 취소' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '취소 완료', TalentBookmarkStateResponse, '관심 재능에서 뺐어요.')
  @ApiErrorResponse(401, '로그인 필요')
  @UseGuards(JwtAuthGuard)
  @Delete(':id/bookmark')
  async unbookmark(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '관심 재능에서 뺐어요.', await this.bookmarkService.remove(member.id, id));
  }

  @ApiOperation({ summary: '재능 상세', description: '비활성화된 재능은 제공자 본인만 조회할 수 있습니다. (다른 사람에게는 404)' })
  @ApiWrappedResponse(200, '상세', TalentDetailResponse)
  @ApiErrorResponse(404, '없는 재능', '재능을 찾을 수 없어요.')
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  async detail(@Param('id', ParseIntPipe) id: number, @CurrentMember() member?: AuthMember) {
    return new ApiResponse(true, '재능 상세입니다.', await this.talentService.detail(id, member?.id));
  }

  @ApiOperation({
    summary: '예약 가능 일정(슬롯)',
    description: 'KST 기준 날짜별 시작 가능 시각. 오늘부터 60일까지, 한 번에 최대 62일. 이미 신청·예약된 시간은 available=false.',
  })
  @ApiWrappedResponse(200, '일정', TalentAvailabilityResponse)
  @ApiErrorResponse(400, '기간 오류')
  @ApiErrorResponse(404, '없는 재능', '재능을 찾을 수 없어요.')
  @Get(':id/availability')
  async availability(@Param('id', ParseIntPipe) id: number, @Query() query: AvailabilityQuery) {
    return new ApiResponse(true, '예약 가능 일정입니다.', await this.talentService.availability(id, query));
  }

  @ApiOperation({ summary: '재능 수정', description: '보낸 필드만 수정합니다. availability·blockedDates 는 전체 교체. 이미 접수된 신청의 조건은 바뀌지 않습니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '수정 완료', TalentDetailResponse, '재능이 수정되었습니다.')
  @ApiErrorResponse(400, '입력값 오류')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @ApiErrorResponse(403, '본인 재능 아님', '본인이 등록한 재능만 수정할 수 있어요.')
  @ApiErrorResponse(404, '없는 재능', '재능을 찾을 수 없어요.')
  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  async update(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember, @Body() dto: UpdateTalentDTO) {
    return new ApiResponse(true, '재능이 수정되었습니다.', await this.talentService.update(id, member.id, dto));
  }

  @ApiOperation({ summary: '재능 공개·비공개 전환', description: 'ACTIVE=공개, INACTIVE=비공개. 비공개로 바꿔도 진행 중인 거래와 이력은 그대로 유지되고 새 신청만 막힙니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '변경 완료', TalentDetailResponse, '재능 상태가 변경되었습니다.')
  @ApiErrorResponse(403, '본인 재능 아님', '본인이 등록한 재능만 수정할 수 있어요.')
  @ApiErrorResponse(404, '없는 재능', '재능을 찾을 수 없어요.')
  @UseGuards(JwtAuthGuard)
  @Patch(':id/status')
  async setStatus(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember, @Body() dto: TalentStatusDTO) {
    return new ApiResponse(true, '재능 상태가 변경되었습니다.', await this.talentService.setStatus(id, member.id, dto.status));
  }

  @ApiOperation({ summary: '재능 비활성화', description: '삭제 대신 비활성화합니다. 기존 신청·예약 이력은 보존되고 새 신청만 막힙니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '비활성화 완료', undefined, '재능이 비활성화되었습니다.')
  @ApiErrorResponse(403, '본인 재능 아님', '본인이 등록한 재능만 수정할 수 있어요.')
  @ApiErrorResponse(404, '없는 재능', '재능을 찾을 수 없어요.')
  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  @HttpCode(200)
  async deactivate(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    await this.talentService.deactivate(id, member.id);
    return new ApiResponse(true, '재능이 비활성화되었습니다.');
  }

  @ApiOperation({
    summary: '대표 이미지 업로드·교체',
    description:
      'STEP 16: JSON { fileId } — 직접 업로드(purpose=TALENT) 후 complete 된 파일 연결 (권장). 하위 호환: multipart/form-data 의 image 필드. 두 방식 모두 서버가 디코딩·재인코딩합니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      oneOf: [
        { type: 'object', required: ['fileId'], properties: { fileId: { type: 'string', format: 'uuid', description: 'STEP 16 직접 업로드 후 complete 된 파일 ID (application/json)' } } },
        { type: 'object', required: ['image'], properties: { image: { type: 'string', format: 'binary', description: '하위 호환 — multipart/form-data' } } },
      ],
    },
  })
  @ApiWrappedResponse(200, '업로드 완료', TalentDetailResponse, '이미지가 저장되었습니다.')
  @ApiErrorResponse(400, '형식 오류', 'JPG, PNG, WEBP 이미지만 업로드할 수 있어요.')
  @ApiErrorResponse(413, '용량 초과', 'File too large')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: TALENT_IMAGE_MAX_BYTES, files: 1 } }))
  @Put(':id/image')
  async uploadImage(
    @Param('id', ParseIntPipe) id: number,
    @CurrentMember() member: AuthMember,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Body() body: AttachFileDTO,
  ) {
    return new ApiResponse(true, '이미지가 저장되었습니다.', await this.talentService.replaceImage(id, member.id, file, body.fileId));
  }

  @ApiOperation({ summary: '대표 이미지 삭제' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '삭제 완료', TalentDetailResponse, '이미지가 삭제되었습니다.')
  @UseGuards(JwtAuthGuard)
  @Delete(':id/image')
  async removeImage(@Param('id', ParseIntPipe) id: number, @CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '이미지가 삭제되었습니다.', await this.talentService.removeImage(id, member.id));
  }
}
