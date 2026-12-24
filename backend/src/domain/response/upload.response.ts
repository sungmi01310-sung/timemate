import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FilePurpose, FileStatus } from '@prisma/client';

export class UploadTargetResponse {
  @ApiProperty({
    example: 'POST',
    description: '항상 POST (multipart/form-data)',
  })
  method: 'POST';

  @ApiProperty({
    example: 'https://{bucket}.s3.ap-northeast-2.amazonaws.com/',
    description:
      'S3 Presigned POST 주소 (로컬 드라이버는 /api/uploads/local/{token})',
  })
  url: string;

  @ApiProperty({
    example: {
      'Content-Type': 'image/webp',
      key: 'staging/profile/3f2c…',
      Policy: '…',
      'X-Amz-Signature': '…',
    },
    description:
      '폼 필드 — 이 필드를 모두 먼저 넣고, 마지막에 파일을 file 필드로 넣는다',
  })
  fields: Record<string, string>;
}

export class PresignedUploadResponse {
  @ApiProperty({
    example: '3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f',
    description: '파일 ID — 완료 요청과 사용처 연결에 쓴다',
  })
  fileId: string;

  @ApiProperty({ enum: FilePurpose })
  purpose: FilePurpose;

  @ApiProperty({ type: UploadTargetResponse })
  upload: UploadTargetResponse;

  @ApiProperty({
    example: 5242880,
    description: '업로드 최대 용량 (바이트) — 저장소가 이보다 크면 거절한다',
  })
  maxBytes: number;

  @ApiProperty({
    example: '2026-12-24T12:05:00+09:00',
    description: '업로드 URL 만료 시각 (기본 5분)',
  })
  expiresAt: string;
}

export class FileAssetResponse {
  @ApiProperty({ example: '3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f' })
  id: string;

  @ApiProperty({ enum: FilePurpose })
  purpose: FilePurpose;

  @ApiProperty({ enum: FileStatus, description: 'VERIFIED 만 사용할 수 있다' })
  status: FileStatus;

  @ApiPropertyOptional({
    nullable: true,
    example:
      'http://localhost:4000/api/files/3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f',
    description:
      '공개 이미지는 고정 주소, 채팅 이미지는 짧게 유효한 서명 URL (DB 에 저장하지 말 것)',
  })
  url: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-12-24T12:05:00+09:00',
    description: '서명 URL 만료 시각 (공개 이미지는 null)',
  })
  urlExpiresAt: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'image/webp',
    description: '서버가 다시 저장한 형식 (항상 WEBP)',
  })
  mimeType: string | null;

  @ApiPropertyOptional({ nullable: true, example: 183224 })
  size: number | null;

  @ApiPropertyOptional({ nullable: true, example: 1280 })
  width: number | null;

  @ApiPropertyOptional({ nullable: true, example: 960 })
  height: number | null;

  @ApiProperty({
    example: false,
    description: '어딘가에 사용 중인지 (사용 중이면 삭제 불가)',
  })
  inUse: boolean;

  @ApiProperty({ example: '2026-12-24T12:00:00+09:00' })
  createdAt: string;
}
