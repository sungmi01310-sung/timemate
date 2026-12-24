import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FilePurpose } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';

/** POST /uploads/presigned-url */
export class CreateUploadDTO {
  @ApiProperty({
    enum: FilePurpose,
    example: FilePurpose.PROFILE,
    description: '용도 — 저장 경로·최대 용량·공개 여부가 정해진다',
  })
  @IsEnum(FilePurpose, { message: '업로드 용도가 올바르지 않아요.' })
  purpose: FilePurpose;

  @ApiProperty({
    example: 'my-photo.jpg',
    description: '원본 파일명 (확장자 확인·표시용. 저장 경로에는 쓰지 않는다)',
  })
  @IsString()
  @Length(1, 255)
  fileName: string;

  @ApiProperty({
    example: 'image/jpeg',
    description: 'image/jpeg · image/png · image/webp',
  })
  @IsString()
  @Length(1, 100)
  contentType: string;

  @ApiProperty({
    example: 482133,
    description:
      '파일 크기 (바이트). 저장소도 업로드 시 같은 상한을 다시 검사한다',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50 * 1024 * 1024)
  size: number;

  @ApiPropertyOptional({
    example: 12,
    description: 'purpose=CHAT 일 때 필수 — 내가 참여한 채팅방',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  chatRoomId?: number;
}

/** 경로의 파일 ID */
export class FileIdParam {
  @ApiProperty({ example: '3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f' })
  @IsUUID('4', { message: '파일 ID 형식이 올바르지 않아요.' })
  id: string;
}

/**
 * 기존 이미지 API(프로필·재능·커뮤니티)에 직접 업로드한 파일을 연결할 때 (JSON 본문)
 * multipart(image 필드)로 보내면 이 값은 비어 있고 기존 방식으로 처리한다.
 */
export class AttachFileDTO {
  @ApiPropertyOptional({
    example: '3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f',
    description: 'POST /uploads/{id}/complete 로 검증이 끝난 파일 ID',
  })
  @IsOptional()
  @IsUUID('4', { message: '파일 ID 형식이 올바르지 않아요.' })
  fileId?: string;
}
