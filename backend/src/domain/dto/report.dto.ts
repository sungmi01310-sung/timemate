import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReportReason, ReportTargetType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** POST /community/reports — 신고자는 JWT 회원 (body 로 받지 않음) */
export class CreateReportDTO {
  @ApiProperty({ enum: ReportTargetType, example: ReportTargetType.POST })
  @IsEnum(ReportTargetType, { message: '신고 대상이 올바르지 않아요.' })
  targetType: ReportTargetType;

  @ApiProperty({ example: 12, description: '게시글 또는 댓글 id' })
  @IsInt()
  @Min(1)
  targetId: number;

  @ApiProperty({ enum: ReportReason, example: ReportReason.SPAM })
  @IsEnum(ReportReason, { message: '신고 사유를 선택해 주세요.' })
  reason: ReportReason;

  @ApiPropertyOptional({ example: '같은 광고 글을 반복해서 올려요.', description: '0~500자' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value))
  @IsString()
  @MaxLength(500, { message: '상세 내용은 500자 이내로 입력해 주세요.' })
  description?: string;
}
