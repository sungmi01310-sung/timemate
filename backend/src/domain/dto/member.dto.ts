import { ApiPropertyOptional } from '@nestjs/swagger';
import { TalentCategory } from '@prisma/client';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { NICKNAME_REGEX } from '../../config/auth.constants.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimEach = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)).filter((v) => v !== '') : value;

/** PATCH /members/me — 기본 프로필 수정 (이메일·비밀번호는 별도 흐름) */
export class UpdateMemberDTO {
  @ApiPropertyOptional({ example: '김민지' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 50, { message: '이름은 1~50자로 입력해 주세요.' })
  memberName?: string;

  @ApiPropertyOptional({ example: '민지메이트' })
  @IsOptional()
  @Transform(trim)
  @Matches(NICKNAME_REGEX, { message: '닉네임은 2~20자의 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있습니다.' })
  memberNickname?: string;

  @ApiPropertyOptional({ example: '사진 찍는 걸 좋아하는 개발자예요.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: '자기소개는 200자 이내로 입력해 주세요.' })
  memberIntroduction?: string;
}

/** PATCH /members/me/onboarding — 관심 재능 / 제공 가능한 재능 */
export class OnboardingDTO {
  @ApiPropertyOptional({ enum: TalentCategory, isArray: true, example: ['dev', 'music'], description: '관심 있는 재능 (복수 선택)' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(8)
  @IsEnum(TalentCategory, { each: true, message: '알 수 없는 카테고리입니다.' })
  interests?: TalentCategory[];

  @ApiPropertyOptional({ enum: TalentCategory, isArray: true, example: ['design'], description: '내가 제공할 수 있는 재능 카테고리' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(8)
  @IsEnum(TalentCategory, { each: true, message: '알 수 없는 카테고리입니다.' })
  offerCategories?: TalentCategory[];

  @ApiPropertyOptional({ type: [String], example: ['피그마', '포토샵'], description: '제공 가능한 재능 키워드 (최대 10개, 각 1~30자)' })
  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(10, { message: '재능 키워드는 최대 10개까지 입력할 수 있습니다.' })
  @IsString({ each: true })
  @Length(1, 30, { each: true, message: '재능 키워드는 1~30자로 입력해 주세요.' })
  skills?: string[];

  @ApiPropertyOptional({ example: 'UI 디자인 기초를 알려드릴 수 있어요.', description: '제공 재능 소개 (최대 300자)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300, { message: '소개는 300자 이내로 입력해 주세요.' })
  offerIntroduction?: string;
}
