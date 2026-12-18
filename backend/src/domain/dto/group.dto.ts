import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { MeetingType, StudyJoinPolicy, TalentCategory } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { DATE_KEY_REGEX } from '../../common/util/kst-time.util.js';
import { GROUP_MEMBERS_MAX, GROUP_MEMBERS_MIN } from '../../config/community.constants.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

/** POST /community/groups — 모임 만들기 (모임장 = JWT 회원) */
export class CreateGroupDTO {
  @ApiProperty({ example: '포토샵 왕초보 4주 완성 스터디', description: '2~60자' })
  @Transform(trim)
  @IsString()
  @Length(2, 60, { message: '모임 이름은 2~60자로 입력해 주세요.' })
  title: string;

  @ApiProperty({ enum: TalentCategory, example: TalentCategory.design })
  @IsEnum(TalentCategory, { message: '카테고리를 선택해 주세요.' })
  category: TalentCategory;

  @ApiProperty({ example: '매주 과제 하나씩, 함께 피드백해요', description: '한 줄 소개 5~120자' })
  @Transform(trim)
  @IsString()
  @Length(5, 120, { message: '한 줄 소개는 5~120자로 입력해 주세요.' })
  summary: string;

  @ApiProperty({ example: '포토샵을 처음 시작하는 분들과 ...', description: '상세 소개 20~5000자' })
  @Transform(trim)
  @IsString()
  @Length(20, 5000, { message: '상세 소개는 20~5000자로 입력해 주세요.' })
  description: string;

  @ApiProperty({ example: '4주 뒤 나만의 포스터 1장 완성', description: '목표 2~500자' })
  @Transform(trim)
  @IsString()
  @Length(2, 500, { message: '목표는 2~500자로 입력해 주세요.' })
  goal: string;

  @ApiPropertyOptional({ example: '포토샵을 설치만 해 둔 분', nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(300)
  target?: string | null;

  @ApiProperty({ example: 6, description: `정원 (모임장 포함 ${GROUP_MEMBERS_MIN}~${GROUP_MEMBERS_MAX}명)` })
  @IsInt()
  @Min(GROUP_MEMBERS_MIN, { message: `정원은 모임장 포함 ${GROUP_MEMBERS_MIN}명 이상이어야 해요.` })
  @Max(GROUP_MEMBERS_MAX, { message: `정원은 최대 ${GROUP_MEMBERS_MAX}명이에요.` })
  maxMembers: number;

  @ApiProperty({ enum: MeetingType, example: MeetingType.ONLINE })
  @IsEnum(MeetingType)
  meetingType: MeetingType;

  @ApiPropertyOptional({ example: '서울 마포구', nullable: true, description: '오프라인 진행 시 필수' })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(50)
  location?: string | null;

  @ApiProperty({ example: '2027-01-04', description: '시작일 (KST, YYYY-MM-DD)' })
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  startDate: string;

  @ApiProperty({ example: '2027-01-31', description: '종료일 (시작일 이후, 최대 1년)' })
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  endDate: string;

  @ApiProperty({ example: '2027-01-02', description: '모집 마감일 (오늘 ~ 시작일, 당일 포함)' })
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  recruitUntil: string;

  @ApiProperty({ example: '매주 화·목 20:00 (1시간)', description: '진행 일정 2~200자' })
  @Transform(trim)
  @IsString()
  @Length(2, 200, { message: '진행 일정은 2~200자로 입력해 주세요.' })
  schedule: string;

  @ApiProperty({ enum: StudyJoinPolicy, example: StudyJoinPolicy.APPROVAL, description: 'INSTANT = 바로 참여 / APPROVAL = 모임장 승인' })
  @IsEnum(StudyJoinPolicy)
  joinPolicy: StudyJoinPolicy;

  @ApiPropertyOptional({ example: 15, description: 'POST /community/images 로 올린 본인 이미지 id (대표 이미지)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  imageId?: number;
}

/** PATCH /community/groups/:id — 모임장만. 날짜·정원 규칙은 서버가 다시 검사 */
export class UpdateGroupDTO extends PartialType(CreateGroupDTO) {}

/** POST /community/groups/:id/join */
export class JoinGroupDTO {
  @ApiPropertyOptional({ example: '열심히 참여하겠습니다!', description: '신청 한마디 (300자 이내)' })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(300)
  message?: string | null;
}

export class GroupListQuery {
  @ApiPropertyOptional({ example: '포토샵', description: '모임 이름·소개 검색' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  q?: string;

  @ApiPropertyOptional({ enum: TalentCategory })
  @IsOptional()
  @IsEnum(TalentCategory)
  category?: TalentCategory;

  @ApiPropertyOptional({ enum: ['recruiting', 'all'], default: 'all', description: 'recruiting = 지금 참여 가능한 모임만' })
  @IsOptional()
  @IsIn(['recruiting', 'all'])
  status?: 'recruiting' | 'all';

  @ApiPropertyOptional({ enum: MeetingType })
  @IsOptional()
  @IsEnum(MeetingType)
  meetingType?: MeetingType;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @ApiPropertyOptional({ example: 9 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  pageSize?: number;
}

