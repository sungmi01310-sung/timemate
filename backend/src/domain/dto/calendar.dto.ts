import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsISO8601, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { DATE_KEY_REGEX } from '../../common/util/kst-time.util.js';

const DATE_MSG = { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' };
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** GET /calendar/me — KST 날짜 범위 (양 끝 포함) */
export class CalendarRangeQuery {
  @ApiProperty({ example: '2026-12-01', description: '시작일 (KST, 포함)' })
  @Matches(DATE_KEY_REGEX, DATE_MSG)
  startAt: string;

  @ApiProperty({ example: '2026-12-31', description: '종료일 (KST, 포함). 최대 62일' })
  @Matches(DATE_KEY_REGEX, DATE_MSG)
  endAt: string;
}

/**
 * 개인 일정 생성·수정 (수정도 전체 값을 보낸다)
 * - allDay=true : startDate ~ endDate (KST 날짜, 포함)
 * - allDay=false: startAt ~ endAt (시간대가 포함된 ISO 8601, 예 2026-12-24T19:00:00+09:00)
 */
export class PersonalEventDTO {
  @ApiProperty({ example: '포트폴리오 정리', maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: '일정 제목을 입력해 주세요.' })
  @MaxLength(100, { message: '일정 제목은 100자 이하로 입력해 주세요.' })
  title: string;

  @ApiPropertyOptional({ example: '디자인 시안 3개 정리하기', maxLength: 1000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000, { message: '메모는 1000자 이하로 입력해 주세요.' })
  description?: string;

  @ApiProperty({ example: false })
  @IsBoolean()
  allDay: boolean;

  @ApiPropertyOptional({ example: '2026-12-24T19:00:00+09:00', description: 'allDay=false 일 때 필수' })
  @ValidateIf((o: PersonalEventDTO) => !o.allDay)
  @IsISO8601({ strict: true }, { message: '시작 시간 형식이 올바르지 않습니다.' })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/, { message: '시간대가 포함된 시간이어야 합니다.' })
  startAt?: string;

  @ApiPropertyOptional({ example: '2026-12-24T21:00:00+09:00', description: 'allDay=false 일 때 필수' })
  @ValidateIf((o: PersonalEventDTO) => !o.allDay)
  @IsISO8601({ strict: true }, { message: '종료 시간 형식이 올바르지 않습니다.' })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/, { message: '시간대가 포함된 시간이어야 합니다.' })
  endAt?: string;

  @ApiPropertyOptional({ example: '2026-12-24', description: 'allDay=true 일 때 필수 (KST)' })
  @ValidateIf((o: PersonalEventDTO) => o.allDay)
  @Matches(DATE_KEY_REGEX, DATE_MSG)
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-25', description: 'allDay=true 일 때 필수 (KST, 포함)' })
  @ValidateIf((o: PersonalEventDTO) => o.allDay)
  @Matches(DATE_KEY_REGEX, DATE_MSG)
  endDate?: string;
}
