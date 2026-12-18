import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TalentCategory } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { DATE_KEY_REGEX } from '../../common/util/kst-time.util.js';
import { CHALLENGE_MAX_DAYS } from '../../config/community.constants.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** POST /community/challenges — 로그인 회원 누구나 */
export class CreateChallengeDTO {
  @ApiProperty({ example: '하루 30분 영어 쉐도잉', description: '2~60자' })
  @Transform(trim)
  @IsString()
  @Length(2, 60, { message: '챌린지 이름은 2~60자로 입력해 주세요.' })
  title: string;

  @ApiProperty({ enum: TalentCategory, example: TalentCategory.language })
  @IsEnum(TalentCategory, { message: '카테고리를 선택해 주세요.' })
  category: TalentCategory;

  @ApiProperty({ example: '매일 짧은 영상을 따라 말하며 발음을 다듬어요.', description: '10~3000자' })
  @Transform(trim)
  @IsString()
  @Length(10, 3000, { message: '소개는 10~3000자로 입력해 주세요.' })
  description: string;

  @ApiProperty({ example: '3주 동안 15번 인증하기', description: '2~200자' })
  @Transform(trim)
  @IsString()
  @Length(2, 200, { message: '목표는 2~200자로 입력해 주세요.' })
  goal: string;

  @ApiProperty({ example: '쉐도잉한 문장과 느낀 점을 적어 주세요.', description: '인증 방법 2~300자' })
  @Transform(trim)
  @IsString()
  @Length(2, 300, { message: '인증 방법은 2~300자로 입력해 주세요.' })
  certMethod: string;

  @ApiProperty({ example: '2026-12-21', description: '시작일 (KST)' })
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  startDate: string;

  @ApiProperty({ example: '2027-01-10', description: `종료일 (최대 ${CHALLENGE_MAX_DAYS}일)` })
  @Matches(DATE_KEY_REGEX, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' })
  endDate: string;

  @ApiProperty({ example: 15, description: '목표 인증 횟수 (1 ~ 기간 일수)' })
  @IsInt()
  @Min(1, { message: '목표 인증 횟수는 1회 이상이에요.' })
  @Max(CHALLENGE_MAX_DAYS)
  targetCount: number;

  @ApiPropertyOptional({ example: 15, description: 'POST /community/images 로 올린 본인 이미지 id' })
  @IsOptional()
  @IsInt()
  @Min(1)
  imageId?: number;
}

/** POST /community/challenges/:id/check-ins — 날짜는 받지 않는다 (서버 KST 오늘) */
export class CheckInDTO {
  @ApiProperty({ example: 'Lesson 3 문장 10개 쉐도잉 완료!', description: '1~500자' })
  @Transform(trim)
  @IsString()
  @Length(1, 500, { message: '인증 내용은 1~500자로 입력해 주세요.' })
  content: string;

  @ApiPropertyOptional({ example: 16, description: '인증 사진 (POST /community/images 로 올린 본인 이미지 id)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  imageId?: number;
}

export const CHALLENGE_FILTERS = ['active', 'upcoming', 'ongoing', 'ended', 'all'] as const;

export class ChallengeListQuery {
  @ApiPropertyOptional({ enum: CHALLENGE_FILTERS, default: 'active', description: 'active = 예정 + 진행 중' })
  @IsOptional()
  @IsIn(CHALLENGE_FILTERS)
  status?: (typeof CHALLENGE_FILTERS)[number];

  @ApiPropertyOptional({ enum: TalentCategory })
  @IsOptional()
  @IsEnum(TalentCategory)
  category?: TalentCategory;

  @ApiPropertyOptional({ enum: ['latest', 'popular'], default: 'latest', description: 'popular = 참여자 많은 순' })
  @IsOptional()
  @IsIn(['latest', 'popular'])
  sort?: 'latest' | 'popular';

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
