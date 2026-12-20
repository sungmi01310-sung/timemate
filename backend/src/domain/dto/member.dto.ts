import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MeetingType, ProfileVisibility, TalentCategory } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsOptional, IsString, Length, Matches, MaxLength, ValidateNested } from 'class-validator';
import { NICKNAME_REGEX } from '../../config/auth.constants.js';
import { UpdateNotificationPreferencesDTO } from './notification.dto.js';
import { PROFILE_LIMITS } from '../../config/member.constants.js';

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

/** 알림 설정 (STEP 11 에서 6개 항목으로 확장) — 보낸 항목만 바뀐다. 같은 값은 PATCH /members/me/notification-preferences 로도 바꿀 수 있다 */
export class NotificationPreferencesDTO extends UpdateNotificationPreferencesDTO {}

/** PATCH /members/me/settings — 계정 설정 (STEP 10) */
export class UpdateSettingsDTO {
  @ApiPropertyOptional({ enum: ProfileVisibility, description: 'PUBLIC 누구나 / MEMBERS 로그인 회원만 / PRIVATE 나만 — 재능 화면의 소개 노출 범위' })
  @IsOptional()
  @IsEnum(ProfileVisibility, { message: '공개 범위가 올바르지 않습니다.' })
  profileVisibility?: ProfileVisibility;

  @ApiPropertyOptional({ type: NotificationPreferencesDTO })
  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationPreferencesDTO)
  notificationPreferences?: NotificationPreferencesDTO;

  @ApiPropertyOptional({ example: false, description: '마케팅 정보 수신 동의 (동의 시각을 함께 기록)' })
  @IsOptional()
  @IsBoolean()
  marketingAgreed?: boolean;
}

/**
 * PATCH /members/me/profile — 마이페이지 프로필 관리 (STEP 10). 보낸 값으로 전체 교체한다.
 * - 한 줄 소개 = memberIntroduction, 자기소개 = offerIntroduction
 * - 관심(INTEREST) · 제공 가능(OFFER) · 배우고 싶은(LEARN) 카테고리 + 제공 재능 키워드(skills)
 */
export class UpdateProfileDTO {
  @ApiProperty({ example: '민지메이트' })
  @Transform(trim)
  @Matches(NICKNAME_REGEX, { message: '닉네임은 2~20자의 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있습니다.' })
  memberNickname: string;

  @ApiPropertyOptional({ example: '디자인으로 시간을 나눠요', maxLength: PROFILE_LIMITS.headline })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(PROFILE_LIMITS.headline, { message: `한 줄 소개는 ${PROFILE_LIMITS.headline}자 이내로 입력해 주세요.` })
  memberIntroduction?: string;

  @ApiPropertyOptional({ example: '5년차 UI 디자이너예요. 피그마 기초부터 포트폴리오까지 함께해요.', maxLength: PROFILE_LIMITS.about })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(PROFILE_LIMITS.about, { message: `자기소개는 ${PROFILE_LIMITS.about}자 이내로 입력해 주세요.` })
  offerIntroduction?: string;

  @ApiProperty({ enum: TalentCategory, isArray: true, example: ['dev'] })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(PROFILE_LIMITS.categories)
  @IsEnum(TalentCategory, { each: true, message: '알 수 없는 카테고리입니다.' })
  interests: TalentCategory[];

  @ApiProperty({ enum: TalentCategory, isArray: true, example: ['design'] })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(PROFILE_LIMITS.categories)
  @IsEnum(TalentCategory, { each: true, message: '알 수 없는 카테고리입니다.' })
  offerCategories: TalentCategory[];

  @ApiProperty({ enum: TalentCategory, isArray: true, example: ['music'], description: '배우고 싶은 재능' })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(PROFILE_LIMITS.categories)
  @IsEnum(TalentCategory, { each: true, message: '알 수 없는 카테고리입니다.' })
  learnCategories: TalentCategory[];

  @ApiProperty({ type: [String], example: ['피그마', '포토샵'], description: '제공 가능한 재능 키워드 (최대 10개, 각 1~30자)' })
  @Transform(trimEach)
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(PROFILE_LIMITS.skills, { message: '재능 키워드는 최대 10개까지 입력할 수 있습니다.' })
  @IsString({ each: true })
  @Length(1, 30, { each: true, message: '재능 키워드는 1~30자로 입력해 주세요.' })
  skills: string[];

  @ApiPropertyOptional({ example: '서울 마포구', maxLength: PROFILE_LIMITS.region })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(PROFILE_LIMITS.region, { message: `지역은 ${PROFILE_LIMITS.region}자 이내로 입력해 주세요.` })
  region?: string;

  @ApiPropertyOptional({ enum: MeetingType, nullable: true, description: '선호 진행 방식 (없으면 null)' })
  @IsOptional()
  @IsEnum(MeetingType, { message: '진행 방식이 올바르지 않습니다.' })
  meetingPreference?: MeetingType | null;
}
