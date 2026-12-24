import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { NICKNAME_REGEX, PASSWORD_POLICY_MESSAGE, PASSWORD_REGEX } from '../../config/auth.constants.js';

/**
 * DTO(Data Transfer Object): 요청 데이터의 "모양"과 "규칙"을 정의한다.
 * 전역 ValidationPipe 가 이 데코레이터를 읽어 컨트롤러에 도달하기 전에 검증한다.
 * (whitelist: DTO 에 없는 필드는 제거, forbidNonWhitelisted: 있으면 400)
 */

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const normalizeEmail = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

/** POST /auth/register */
export class RegisterDTO {
  @ApiProperty({ example: 'mate@timemate.kr', description: '이메일 (로그인 ID)' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: '올바른 이메일 형식이 아닙니다.' })
  @MaxLength(191, { message: '이메일이 너무 깁니다.' })
  memberEmail: string;

  @ApiProperty({ example: 'timemate123', description: PASSWORD_POLICY_MESSAGE })
  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
  memberPassword: string;

  @ApiProperty({ example: 'timemate123', description: '비밀번호 확인' })
  @IsString({ message: '비밀번호 확인을 입력해 주세요.' })
  memberPasswordConfirm: string;

  @ApiProperty({ example: '김민지', description: '이름 (1~50자)' })
  @Transform(trim)
  @IsString()
  @Length(1, 50, { message: '이름은 1~50자로 입력해 주세요.' })
  memberName: string;

  @ApiProperty({ example: '민지메이트', description: '닉네임 (2~20자, 한글·영문·숫자·_ / 중복 불가)' })
  @Transform(trim)
  @IsString()
  @Matches(NICKNAME_REGEX, { message: '닉네임은 2~20자의 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있습니다.' })
  memberNickname: string;

  @ApiPropertyOptional({ example: '사진 찍는 걸 좋아하는 개발자예요.', description: '간단한 자기소개 (최대 200자)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: '자기소개는 200자 이내로 입력해 주세요.' })
  memberIntroduction?: string;

  @ApiProperty({ example: true, description: '[필수] 서비스 이용약관 동의' })
  @Equals(true, { message: '서비스 이용약관에 동의해 주세요.' })
  agreeTerms: boolean;

  @ApiProperty({ example: true, description: '[필수] 개인정보 수집 및 이용 동의' })
  @Equals(true, { message: '개인정보 수집 및 이용에 동의해 주세요.' })
  agreePrivacy: boolean;

  @ApiPropertyOptional({ example: false, description: '[선택] 마케팅 정보 수신 동의' })
  @IsOptional()
  @IsBoolean()
  agreeMarketing?: boolean;
}

/** POST /auth/login (실제 검증은 LocalStrategy 가 수행, Swagger 문서용) */
export class LoginDTO {
  @ApiProperty({ example: 'mate@timemate.kr' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: '올바른 이메일 형식이 아닙니다.' })
  memberEmail: string;

  @ApiProperty({ example: 'timemate123' })
  @IsString()
  @Length(1, 64)
  memberPassword: string;

  @ApiPropertyOptional({ example: true, description: '로그인 상태 유지 (Refresh Token 7일, 미선택 시 브라우저 세션 + 1일)' })
  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}

/** GET /auth/check-email?memberEmail= */
export class CheckEmailQuery {
  @ApiProperty({ example: 'mate@timemate.kr' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: '올바른 이메일 형식이 아닙니다.' })
  @MaxLength(191)
  memberEmail: string;
}

/** GET /auth/check-nickname?memberNickname= */
export class CheckNicknameQuery {
  @ApiProperty({ example: '민지메이트' })
  @Transform(trim)
  @Matches(NICKNAME_REGEX, { message: '닉네임은 2~20자의 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있습니다.' })
  memberNickname: string;
}

/** POST /auth/forgot-password */
export class ForgotPasswordDTO {
  @ApiProperty({ example: 'mate@timemate.kr' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: '올바른 이메일 형식이 아닙니다.' })
  @MaxLength(191)
  memberEmail: string;
}

/** GET /auth/reset-password/verify?token= */
export class ResetTokenQuery {
  @ApiProperty({ description: '이메일로 전달된 재설정 토큰' })
  @IsString()
  @Length(43, 43, { message: '유효하지 않은 링크입니다.' })
  token: string;
}

/** POST /auth/email-verification/confirm (STEP 16) */
export class EmailVerificationConfirmDTO {
  @ApiProperty({ description: "인증 메일 링크의 token (43자)" })
  @IsString()
  @Length(43, 43, { message: "유효하지 않은 링크입니다." })
  token: string;
}

/** PATCH /auth/password — 로그인한 상태에서 비밀번호 변경 (STEP 10) */
export class ChangePasswordDTO {
  @ApiProperty({ example: 'oldpass1234' })
  @IsString()
  @MaxLength(64)
  currentPassword: string;

  @ApiProperty({ example: 'newpass5678', description: PASSWORD_POLICY_MESSAGE })
  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
  newPassword: string;

  @ApiProperty({ example: 'newpass5678' })
  @IsString({ message: '비밀번호 확인을 입력해 주세요.' })
  newPasswordConfirm: string;
}

/** POST /auth/withdrawal — 회원 탈퇴 (STEP 10) */
export class WithdrawDTO {
  @ApiPropertyOptional({ description: '이메일 가입 회원은 필수 (본인 확인)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  password?: string;

  @ApiProperty({ example: '탈퇴합니다', description: '확인 문구를 그대로 입력' })
  @IsIn(['탈퇴합니다'], { message: "확인 문구 '탈퇴합니다'를 정확히 입력해 주세요." })
  confirmText: string;
}

/** POST /auth/reset-password */
export class ResetPasswordDTO {
  @ApiProperty({ description: '이메일로 전달된 재설정 토큰 (43자)' })
  @IsString()
  @Length(43, 43, { message: '유효하지 않은 링크입니다.' })
  token: string;

  @ApiProperty({ example: 'newpass1234', description: PASSWORD_POLICY_MESSAGE })
  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
  newPassword: string;

  @ApiProperty({ example: 'newpass1234' })
  @IsString({ message: '비밀번호 확인을 입력해 주세요.' })
  newPasswordConfirm: string;
}
