import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { MeetingType, TalentCategory, TalentStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DURATION_OPTIONS } from '../../config/booking.constants.js';
import { DATE_KEY_REGEX, HHMM_REGEX } from '../../common/util/kst-time.util.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimList = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)).filter((v) => v !== '') : value;

/** 주간 예약 가능 시간 (KST) */
export class AvailabilitySlotDTO {
  @ApiProperty({ example: 1, description: '요일 (0=일 ~ 6=토)' })
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek: number;

  @ApiProperty({ example: '19:00', description: '시작 시간 (HH:mm, 30분 단위)' })
  @Matches(HHMM_REGEX, { message: '시간은 HH:mm 형식이어야 합니다.' })
  start: string;

  @ApiProperty({ example: '22:00', description: '종료 시간 (HH:mm, 30분 단위, 24:00 가능)' })
  @Matches(HHMM_REGEX, { message: '시간은 HH:mm 형식이어야 합니다.' })
  end: string;
}

/** POST /talents — 재능 등록 */
export class CreateTalentDTO {
  @ApiProperty({ example: '왕초보를 위한 프리미어 프로 영상 편집', description: '재능 제목 (2~60자)' })
  @Transform(trim)
  @IsString()
  @Length(2, 60, { message: '제목은 2~60자로 입력해 주세요.' })
  title: string;

  @ApiProperty({ enum: TalentCategory, example: TalentCategory.video })
  @IsEnum(TalentCategory, { message: '카테고리를 선택해 주세요.' })
  category: TalentCategory;

  @ApiProperty({ example: '브이로그 컷 편집부터 자막까지 2시간이면 충분해요', description: '한 줄 소개 (5~100자)' })
  @Transform(trim)
  @IsString()
  @Length(5, 100, { message: '한 줄 소개는 5~100자로 입력해 주세요.' })
  summary: string;

  @ApiProperty({ example: '편집 프로그램을 처음 켜보는 분도 따라올 수 있도록 ...', description: '상세 설명 (20~3000자)' })
  @Transform(trim)
  @IsString()
  @Length(20, 3000, { message: '상세 설명은 20~3000자로 입력해 주세요.' })
  description: string;

  @ApiProperty({ type: [String], example: ['컷 편집 단축키', '자막 템플릿 만들기'], description: '제공 가능한 내용 (1~10개, 각 100자 이내)' })
  @Transform(trimList)
  @IsArray()
  @ArrayMinSize(1, { message: '제공 가능한 내용을 1개 이상 입력해 주세요.' })
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true, message: '항목은 100자 이내로 입력해 주세요.' })
  offerings: string[];

  @ApiPropertyOptional({ type: [String], example: ['영상 편집이 처음인 분'] })
  @IsOptional()
  @Transform(trimList)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true, message: '항목은 100자 이내로 입력해 주세요.' })
  targets?: string[];

  @ApiPropertyOptional({ type: [String], example: ['프리미어 프로가 설치된 노트북'] })
  @IsOptional()
  @Transform(trimList)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true, message: '항목은 100자 이내로 입력해 주세요.' })
  materials?: string[];

  @ApiPropertyOptional({ type: [String], example: ['화면 공유로 함께 편집해요'] })
  @IsOptional()
  @Transform(trimList)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true, message: '항목은 100자 이내로 입력해 주세요.' })
  process?: string[];

  @ApiPropertyOptional({ type: [String], example: ['녹화는 미리 협의해 주세요'] })
  @IsOptional()
  @Transform(trimList)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true, message: '항목은 100자 이내로 입력해 주세요.' })
  notes?: string[];

  @ApiProperty({ enum: DURATION_OPTIONS, example: 120, description: '1회 진행 시간(분) — 60분 단위, 60~480. 필요 코인은 서버가 계산' })
  @Type(() => Number)
  @IsIn(DURATION_OPTIONS as unknown as number[], { message: '진행 시간은 1~8시간(1시간 단위)으로 선택해 주세요.' })
  durationMinutes: number;

  @ApiProperty({ enum: MeetingType, example: MeetingType.ONLINE })
  @IsEnum(MeetingType, { message: '진행 방식을 선택해 주세요.' })
  meetingType: MeetingType;

  @ApiPropertyOptional({ example: '서울 마포구', description: '오프라인 진행 지역 (OFFLINE·BOTH 필수, 50자 이내)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50, { message: '지역은 50자 이내로 입력해 주세요.' })
  location?: string;

  @ApiProperty({ type: [AvailabilitySlotDTO], description: '주간 예약 가능 시간 (KST, 1~21개, 같은 요일 내 겹침 불가)' })
  @IsArray()
  @ArrayMinSize(1, { message: '예약 가능 시간을 1개 이상 추가해 주세요.' })
  @ArrayMaxSize(21)
  @ValidateNested({ each: true })
  @Type(() => AvailabilitySlotDTO)
  availability: AvailabilitySlotDTO[];

  @ApiPropertyOptional({ type: [String], example: ['2026-12-25'], description: '예약 불가 날짜 (KST, YYYY-MM-DD, 최대 60개)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @ArrayUnique()
  @Matches(DATE_KEY_REGEX, { each: true, message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  blockedDates?: string[];
}

/** PATCH /talents/:id — 보낸 필드만 수정 (배열은 전체 교체) */
export class UpdateTalentDTO extends PartialType(CreateTalentDTO) {}

/** PATCH /talents/:id/status — 공개(ACTIVE) / 비공개(INACTIVE) 전환 (STEP 10) */
export class TalentStatusDTO {
  @ApiProperty({ enum: TalentStatus, example: TalentStatus.INACTIVE })
  @IsEnum(TalentStatus, { message: '상태 값이 올바르지 않습니다.' })
  status: TalentStatus;
}

/** GET /talents — 검색 조건 (프론트 lib/talentQuery.ts 와 같은 이름) */
export class TalentSearchQuery {
  @ApiPropertyOptional({ example: '영상 편집' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  q?: string;

  @ApiPropertyOptional({ enum: TalentCategory })
  @IsOptional()
  @IsEnum(TalentCategory)
  category?: TalentCategory;

  @ApiPropertyOptional({ enum: ['online', 'offline'], description: 'BOTH 재능은 양쪽 모두에 포함' })
  @IsOptional()
  @IsIn(['online', 'offline'])
  mode?: 'online' | 'offline';

  @ApiPropertyOptional({ example: '서울 마포구' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  region?: string;

  @ApiPropertyOptional({ example: '1,2', description: '진행 시간(시간) 다중 선택, 3 = 3시간 이상' })
  @IsOptional()
  @Matches(/^[123](,[123])*$/, { message: 'hours 는 1,2,3 중에서 선택해 주세요.' })
  hours?: string;

  @ApiPropertyOptional({ example: 3, description: "필요 코인이 이 값 이하인 재능만 ('내 코인 이내' 필터. 잔액 검증은 확정 때 서버가 다시 함)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(99)
  maxCoin?: number;

  @ApiPropertyOptional({ example: 3, description: '특정 제공자의 재능만' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  provider?: number;

  @ApiPropertyOptional({ enum: ['recommended', 'popular', 'rating', 'latest'], default: 'recommended' })
  @IsOptional()
  @IsIn(['recommended', 'popular', 'rating', 'latest'])
  sort?: 'recommended' | 'popular' | 'rating' | 'latest';

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @ApiPropertyOptional({ example: 9, default: 9, description: '최대 24' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  pageSize?: number;

  @ApiPropertyOptional({ example: '3,5', description: '여러 재능 id 조회 (최대 24개)' })
  @IsOptional()
  @Matches(/^\d+(,\d+){0,23}$/)
  ids?: string;
}

/** GET /talents/:id/availability?from=&to= */
export class AvailabilityQuery {
  @ApiPropertyOptional({ example: '2026-12-18', description: '조회 시작일 (KST, 기본: 오늘)' })
  @IsOptional()
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  from?: string;

  @ApiPropertyOptional({ example: '2027-01-31', description: '조회 종료일 (KST, 기본: 시작일 + 41일, 최대 62일 범위)' })
  @IsOptional()
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  to?: string;
}
