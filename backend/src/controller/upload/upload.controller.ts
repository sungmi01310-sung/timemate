import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { FileStatus } from '@prisma/client';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import {
  ApiErrorResponse,
  ApiWrappedResponse,
} from '../../common/swagger/api-wrapped-response.js';
import { UploadException } from '../../common/exception/upload.exception.js';
import { CreateUploadDTO, FileIdParam } from '../../domain/dto/upload.dto.js';
import {
  FileAssetResponse,
  PresignedUploadResponse,
} from '../../domain/response/upload.response.js';
import { UploadService } from '../../service/upload/upload.service.js';
import { LocalStorageDriver } from '../../service/upload/local-storage.driver.js';
import {
  STORAGE_DRIVER,
  type StorageDriver,
} from '../../service/upload/storage.driver.js';
import { PrismaService } from '../../service/prisma/prisma.service.js';
import { PURPOSE_POLICY } from '../../config/upload.constants.js';
import type { AuthMember } from '../../type/auth.type.js';
import type { UploadedImageFile } from '../../type/upload.type.js';

const MAX_UPLOAD_BYTES = Math.max(
  ...Object.values(PURPOSE_POLICY).map((p) => p.maxBytes),
);

/**
 * 파일 업로드 API (STEP 16)
 *
 * 1. POST /uploads/presigned-url → 업로드 URL (PENDING)
 * 2. 클라이언트가 그 URL 로 직접 업로드 (S3 Presigned POST, 로컬 드라이버는 /uploads/local/{token})
 * 3. POST /uploads/{id}/complete → 서버 검증·재인코딩 후 VERIFIED
 * 4. 각 기능 API 에 fileId 로 연결 (프로필·재능·커뮤니티) 또는 채팅 message:send 의 attachmentId
 */
@ApiTags('Uploads')
@Controller('uploads')
export class UploadController {
  constructor(
    private readonly uploads: UploadService,
    @Inject(STORAGE_DRIVER) private readonly driver: StorageDriver,
    private readonly prisma: PrismaService,
  ) {}

  @ApiOperation({
    summary: '업로드 URL 발급',
    description:
      'JPG·PNG·WEBP 만, 용도별 최대 용량(프로필·재능·커뮤니티 5MB, 채팅 10MB). URL 은 기본 5분 유효하며 이 파일 하나(서버가 만든 임시 경로)에만 쓸 수 있습니다. ' +
      'URL 발급은 업로드 성공이 아닙니다 — 업로드 후 반드시 complete 를 호출해야 사용할 수 있습니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(
    201,
    '발급 완료',
    PresignedUploadResponse,
    '업로드 URL 이 발급되었습니다.',
  )
  @ApiErrorResponse(
    400,
    'UNSUPPORTED_FILE_TYPE · INVALID_UPLOAD_REQUEST',
    'JPG, PNG, WEBP 이미지만 올릴 수 있어요.',
  )
  @ApiErrorResponse(
    404,
    '채팅방 참여자가 아님 (FILE_NOT_FOUND)',
    '채팅방을 찾을 수 없어요.',
  )
  @ApiErrorResponse(
    413,
    'FILE_TOO_LARGE',
    '이미지는 5MB 이하만 올릴 수 있어요.',
  )
  @ApiErrorResponse(
    429,
    'TOO_MANY_UPLOADS',
    '이미지를 너무 자주 올리고 있어요. 잠시 후 다시 시도해 주세요.',
  )
  @ApiErrorResponse(
    503,
    'STORAGE_UNAVAILABLE (retryable)',
    '이미지 저장소에 잠시 문제가 있어요. 잠시 후 다시 시도해 주세요.',
  )
  @UseGuards(JwtAuthGuard)
  @Post('presigned-url')
  async create(
    @CurrentMember() member: AuthMember,
    @Body() dto: CreateUploadDTO,
  ) {
    return new ApiResponse(
      true,
      '업로드 URL 이 발급되었습니다.',
      await this.uploads.createUpload(member.id, dto),
    );
  }

  @ApiOperation({
    summary: '업로드 완료 · 서버 검증',
    description:
      '저장소의 파일을 서버가 직접 읽어 실제 형식·디코딩 가능 여부·해상도를 확인하고, WEBP 로 다시 저장합니다(EXIF 제거). ' +
      '같은 요청을 다시 보내면 같은 결과를 돌려줍니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(
    200,
    '검증 완료',
    FileAssetResponse,
    '이미지가 업로드되었습니다.',
  )
  @ApiErrorResponse(
    404,
    'FILE_NOT_FOUND — 없거나 내 파일이 아님',
    '파일을 찾을 수 없어요.',
  )
  @ApiErrorResponse(
    409,
    'UPLOAD_NOT_FOUND(아직 업로드 안 됨, retryable) · UPLOAD_IN_PROGRESS · FILE_NOT_USABLE',
    '업로드된 파일을 찾지 못했어요. 다시 업로드해 주세요.',
  )
  @ApiErrorResponse(
    410,
    'UPLOAD_EXPIRED',
    '업로드 시간이 지났어요. 이미지를 다시 선택해 주세요.',
  )
  @ApiErrorResponse(
    422,
    'INVALID_IMAGE · IMAGE_DIMENSION_INVALID',
    '이미지 파일을 읽을 수 없어요. 손상되지 않은 이미지를 올려 주세요.',
  )
  @ApiErrorResponse(
    503,
    'STORAGE_UNAVAILABLE (retryable)',
    '이미지 저장소에 잠시 문제가 있어요. 잠시 후 다시 시도해 주세요.',
  )
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post(':id/complete')
  async complete(
    @CurrentMember() member: AuthMember,
    @Param() { id }: FileIdParam,
  ) {
    return new ApiResponse(
      true,
      '이미지가 업로드되었습니다.',
      await this.uploads.complete(member.id, id),
    );
  }

  @ApiOperation({
    summary: '파일 조회',
    description:
      '내 파일, 또는 내가 참여한 채팅방에 보내진 이미지. 채팅 이미지의 url 은 5분 유효한 서명 URL 입니다 (만료되면 다시 조회).',
  })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '조회 완료', FileAssetResponse)
  @ApiErrorResponse(404, 'FILE_NOT_FOUND', '파일을 찾을 수 없어요.')
  @UseGuards(JwtAuthGuard)
  @Get(':id')
  async get(@CurrentMember() member: AuthMember, @Param() { id }: FileIdParam) {
    return new ApiResponse(
      true,
      '요청이 완료되었습니다.',
      await this.uploads.get(member.id, id),
    );
  }

  @ApiOperation({
    summary: '파일 삭제',
    description:
      '아직 어디에도 쓰이지 않은 내 파일만 삭제할 수 있습니다 (업로드 취소 등).',
  })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '삭제 완료', undefined, '파일이 삭제되었습니다.')
  @ApiErrorResponse(404, 'FILE_NOT_FOUND', '파일을 찾을 수 없어요.')
  @ApiErrorResponse(409, 'FILE_IN_USE', '사용 중인 이미지라 삭제할 수 없어요.')
  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  async remove(
    @CurrentMember() member: AuthMember,
    @Param() { id }: FileIdParam,
  ) {
    return new ApiResponse(
      true,
      '파일이 삭제되었습니다.',
      await this.uploads.remove(member.id, id),
    );
  }

  /**
   * 로컬 드라이버 전용 업로드 대상 (S3 Presigned POST 대신) — 서명된 token 이 권한이다.
   * token 의 key·형식·최대 용량과 다르면 거절하고, PENDING 상태일 때만 받는다.
   */
  @ApiExcludeEndpoint()
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 },
    }),
  )
  @Post('local/:token')
  async localUpload(
    @Param('token') token: string,
    @Req() req: Request,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    if (!(this.driver instanceof LocalStorageDriver))
      throw new UploadException('FILE_NOT_FOUND', '파일을 찾을 수 없어요.');
    const claim = this.driver.verify(token, 'put');
    if (!claim)
      throw new UploadException(
        'UPLOAD_EXPIRED',
        '업로드 시간이 지났어요. 이미지를 다시 선택해 주세요.',
      );
    const declared = (req.body as Record<string, unknown> | undefined)?.[
      'Content-Type'
    ];
    if (!file?.buffer?.length || declared !== claim.type) {
      throw new UploadException(
        'INVALID_UPLOAD_REQUEST',
        '업로드 요청이 올바르지 않아요.',
      );
    }
    if (file.size > (claim.max ?? 0))
      throw new UploadException('FILE_TOO_LARGE', '이미지 용량이 너무 커요.');
    const publicId = claim.key.split('/').pop() ?? '';
    const row = await this.prisma.fileAsset.findUnique({
      where: { publicId },
      select: { status: true, stagingKey: true },
    });
    if (
      !row ||
      row.stagingKey !== claim.key ||
      row.status !== FileStatus.PENDING
    ) {
      throw new UploadException(
        'UPLOAD_EXPIRED',
        '이미 처리된 업로드예요. 이미지를 다시 선택해 주세요.',
      );
    }
    await this.driver.writeStaging(claim.key, file.buffer);
  }
}

/**
 * 이미지 조회 (인증 없이 <img src> 로 쓰는 주소)
 * - /files/{id}: 공개 이미지(프로필·재능·커뮤니티)만. 채팅 이미지는 404
 * - /files/private/{token}: 로컬 드라이버의 짧은 서명 URL (S3 는 S3 서명 URL 을 그대로 씀)
 */
@ApiTags('Uploads')
@Controller('files')
export class FileController {
  constructor(
    private readonly uploads: UploadService,
    @Inject(STORAGE_DRIVER) private readonly driver: StorageDriver,
  ) {}

  @ApiExcludeEndpoint()
  @Get('private/:token')
  privateFile(@Param('token') token: string, @Res() res: Response) {
    if (!(this.driver instanceof LocalStorageDriver))
      throw new UploadException('FILE_NOT_FOUND', '파일을 찾을 수 없어요.');
    const claim = this.driver.verify(token, 'get');
    const stream = claim ? this.driver.openStream(claim.key) : null;
    if (!claim || !stream)
      throw new UploadException('FILE_NOT_FOUND', '파일을 찾을 수 없어요.');
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    stream.on('error', () => res.destroy()).pipe(res);
  }

  @ApiOperation({
    summary: '공개 이미지',
    description:
      '검증된 공개 이미지만 내려줍니다. S3 저장소는 짧게 유효한 S3 주소로 이동(302)합니다.',
  })
  @Get(':id')
  async publicFile(@Param() { id }: FileIdParam, @Res() res: Response) {
    const row = await this.uploads.findPublic(id);
    if (!row?.objectKey)
      throw new UploadException('FILE_NOT_FOUND', '파일을 찾을 수 없어요.');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (this.driver.openStream) {
      const stream = this.driver.openStream(row.objectKey);
      if (!stream)
        throw new UploadException('FILE_NOT_FOUND', '파일을 찾을 수 없어요.');
      res.setHeader('Content-Type', 'image/webp');
      // 같은 ID 의 내용은 바뀌지 않는다 (교체하면 새 ID) — 길게 캐시
      res.setHeader('Cache-Control', 'public, max-age=86400');
      stream.on('error', () => res.destroy()).pipe(res);
      return;
    }
    const url = await this.uploads.signedUrl(row.objectKey);
    res.setHeader('Cache-Control', 'private, max-age=240');
    res.redirect(302, url);
  }
}
