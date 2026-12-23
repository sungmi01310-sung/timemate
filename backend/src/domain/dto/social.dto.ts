import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { NICKNAME_REGEX } from '../../config/auth.constants.js';
import {
  SOCIAL_PROVIDERS,
  type SocialProviderKey,
} from '../../config/social.constants.js';

/** 소셜 로그인 DTO (STEP 13) */

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** GET /auth/{kakao|naver|google} — 로그인 시작 */
export class SocialStartQuery {
  @ApiPropertyOptional({
    enum: ['login', 'link'],
    default: 'login',
    description: 'login: 로그인·가입 / link: 로그인한 계정에 소셜 계정 연결',
  })
  @IsOptional()
  @IsIn(['login', 'link'])
  mode?: 'login' | 'link';

  @ApiPropertyOptional({
    example: '/my',
    description:
      '로그인 후 돌아갈 서비스 내부 경로 (/ 로 시작). 외부 주소는 무시됩니다.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  next?: string;

  @ApiPropertyOptional({
    enum: ['0', '1'],
    description: '로그인 상태 유지 (1 = 7일)',
  })
  @IsOptional()
  @IsIn(['0', '1'])
  remember?: '0' | '1';
}

/** POST /auth/social/signup — 처음 소셜 로그인한 사용자의 가입 완료 */
export class SocialSignupDTO {
  @ApiProperty({
    example: '민지메이트',
    description: '닉네임 (2~20자, 한글·영문·숫자·밑줄)',
  })
  @Transform(trim)
  @Matches(NICKNAME_REGEX, {
    message:
      '닉네임은 2~20자의 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있습니다.',
  })
  memberNickname: string;

  @ApiProperty({ example: true, description: '서비스 이용약관 동의 (필수)' })
  @Equals(true, { message: '서비스 이용약관에 동의해 주세요.' })
  agreeTerms: boolean;

  @ApiProperty({
    example: true,
    description: '개인정보 수집 및 이용 동의 (필수)',
  })
  @Equals(true, { message: '개인정보 수집 및 이용에 동의해 주세요.' })
  agreePrivacy: boolean;

  @ApiPropertyOptional({
    example: false,
    description: '마케팅 정보 수신 동의 (선택)',
  })
  @IsOptional()
  @IsBoolean()
  agreeMarketing?: boolean;
}

/** DELETE /auth/social-accounts/:provider */
export class SocialProviderParam {
  @ApiProperty({ enum: SOCIAL_PROVIDERS })
  @IsIn(SOCIAL_PROVIDERS as unknown as string[], {
    message: '지원하지 않는 소셜 서비스입니다.',
  })
  provider: SocialProviderKey;
}
