import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus, DisputeReason } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, MaxLength, Min, Max } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** POST /bookings — 재능 신청 (신청자 ID 는 JWT 에서 가져온다) */
export class CreateBookingDTO {
  @ApiProperty({ example: 1, description: '신청할 재능 ID' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  talentId: number;

  @ApiProperty({
    example: '2026-12-22T19:00:00+09:00',
    description: '시작 시각 (ISO 8601, 시간대 포함). GET /talents/:id/availability 의 slots[].startAt 값을 그대로 사용',
  })
  @IsISO8601({ strict: true }, { message: '시작 시각 형식이 올바르지 않습니다.' })
  startAt: string;

  @ApiPropertyOptional({ enum: ['ONLINE', 'OFFLINE'], description: '재능이 BOTH(온·오프라인) 일 때 원하는 방식 (기본: ONLINE)' })
  @IsOptional()
  @IsIn(['ONLINE', 'OFFLINE'])
  meetingType?: 'ONLINE' | 'OFFLINE';

  @ApiProperty({ example: '컷 편집을 빠르게 하는 방법이 궁금해요!', description: '제공자에게 전달할 메시지 (5~500자)' })
  @Transform(trim)
  @IsString()
  @Length(5, 500, { message: '신청 메시지는 5~500자로 입력해 주세요.' })
  message: string;
}

/** PATCH /bookings/:id/reject */
export class RejectBookingDTO {
  @ApiPropertyOptional({ example: '해당 날짜에 개인 일정이 생겼어요.', description: '거절 사유 (선택, 200자 이내)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: '거절 사유는 200자 이내로 입력해 주세요.' })
  reason?: string;
}

/** PATCH /bookings/:id/cancel */
export class CancelBookingDTO {
  @ApiPropertyOptional({ example: '일정이 겹쳐서 취소합니다.', description: '취소 사유 (선택, 200자 이내)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: '취소 사유는 200자 이내로 입력해 주세요.' })
  reason?: string;
}

/** GET /bookings/me, /bookings/received */
export class BookingListQuery {
  @ApiPropertyOptional({ enum: BookingStatus, description: '상태 필터' })
  @IsOptional()
  @IsIn(Object.values(BookingStatus))
  status?: BookingStatus;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'CANCELLED'], description: '상태 묶음 — ACTIVE: 대기·수락·진행·분쟁 / CANCELLED: 취소·거절 (status 와 함께 쓰면 status 우선)' })
  @IsOptional()
  @IsIn(['ACTIVE', 'CANCELLED'])
  statusGroup?: 'ACTIVE' | 'CANCELLED';

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 10, default: 10, description: '최대 30' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  pageSize?: number;
}

/** POST /bookings/:id/dispute — 문제 신고 (정산 보류) */
export class DisputeBookingDTO {
  @ApiProperty({ enum: DisputeReason, example: DisputeReason.NO_SHOW, description: '신고 사유' })
  @IsEnum(DisputeReason, { message: '신고 사유를 선택해 주세요.' })
  reason: DisputeReason;

  @ApiProperty({ example: '약속 시간에 연락이 없었어요.', description: '상세 내용 (5~1000자)' })
  @Transform(trim)
  @IsString()
  @Length(5, 1000, { message: '상세 내용은 5~1000자로 입력해 주세요.' })
  description: string;
}
