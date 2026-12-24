import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from '../../service/auth/auth.service.js';
import { WithdrawalService } from '../../service/auth/withdrawal.service.js';
import { LocalAuthGuard } from '../../module/auth/guard/local-auth.guard.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import {
  CheckEmailQuery,
  CheckNicknameQuery,
  EmailVerificationConfirmDTO,
  ForgotPasswordDTO,
  LoginDTO,
  RegisterDTO,
  ResetPasswordDTO,
  ResetTokenQuery,
  ChangePasswordDTO,
  WithdrawDTO,
} from '../../domain/dto/auth.dto.js';
import { AvailabilityResponse, MemberResponse, ResetTokenStatusResponse, WithdrawalPreviewResponse } from '../../domain/response/member.response.js';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '../../config/auth.constants.js';
import type { AuthMember, LocalAuthRequest } from '../../type/auth.type.js';
import { clearAuthCookies, setAccessCookie, setAuthCookies } from './auth-cookie.js';

const cookie = (req: Request, name: string) => (req.cookies as Record<string, string | undefined> | undefined)?.[name];

/**
 * 인증 API — /api/auth/*
 * Controller 역할: HTTP 요청 수신 → DTO 검증(ValidationPipe) → Service 호출 → 응답(쿠키 포함) 반환
 * 비즈니스 로직은 AuthService 에 있다.
 */
@ApiTags('Auth (인증)')
@Controller('auth')
export class AuthController {
  private readonly secureCookie: boolean;

  constructor(
    private readonly authService: AuthService,
    private readonly withdrawalService: WithdrawalService,
    config: ConfigService,
  ) {
    this.secureCookie = config.get<string>('COOKIE_SECURE') === 'true';
  }

  @ApiOperation({ summary: '회원가입', description: '이메일·비밀번호·기본 프로필·약관 동의를 받아 회원을 생성합니다. 가입 후 자동 로그인은 하지 않습니다.' })
  @ApiWrappedResponse(201, '가입 완료', MemberResponse, '회원가입이 완료되었습니다.')
  @ApiErrorResponse(400, '입력값 오류 / 비밀번호 불일치 / 필수 약관 미동의', '비밀번호가 일치하지 않습니다.')
  @ApiErrorResponse(409, '이메일 또는 닉네임 중복', '이미 가입된 이메일입니다.')
  @HttpCode(HttpStatus.CREATED)
  @Post('register')
  async register(@Body() dto: RegisterDTO) {
    const member = await this.authService.register(dto);
    return new ApiResponse(true, '회원가입이 완료되었습니다.', member);
  }

  @ApiOperation({
    summary: '로그인',
    description:
      '성공 시 HttpOnly 쿠키로 accessToken(15분)·refreshToken(로그인 유지 7일 / 미선택 1일, 세션 쿠키)을 설정하고 회원 정보를 반환합니다. 토큰은 응답 본문에 포함하지 않습니다.',
  })
  @ApiBody({ type: LoginDTO })
  @ApiWrappedResponse(200, '로그인 성공 (Set-Cookie)', MemberResponse, '로그인되었습니다.')
  @ApiErrorResponse(401, '이메일 또는 비밀번호 불일치 (계정 존재 여부 비노출)', '이메일 또는 비밀번호가 올바르지 않습니다.')
  @ApiErrorResponse(429, '로그인 실패 5회 초과 — 15분 차단', '로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요.')
  @HttpCode(HttpStatus.OK)
  @Post('login')
  @UseGuards(LocalAuthGuard) // 요청을 가로채 LocalStrategy.validate 실행
  async login(@Req() req: LocalAuthRequest, @Body() dto: LoginDTO, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.authService.login(req.user, dto.rememberMe === true);
    setAuthCookies(res, tokens, this.secureCookie);
    const member = await this.authService.me(req.user.id);
    return new ApiResponse(true, '로그인되었습니다.', member);
  }

  @ApiOperation({
    summary: '토큰 재발급',
    description: 'refreshToken 쿠키로 새 accessToken 을 발급하고 refreshToken 도 교체(Rotation)합니다. 이미 사용된 refreshToken 을 다시 보내면 해당 세션이 폐기됩니다.',
  })
  @ApiCookieAuth('refreshToken')
  @ApiWrappedResponse(200, '재발급 완료 (Set-Cookie)', undefined, '토큰이 재발급되었습니다.')
  @ApiErrorResponse(401, 'refreshToken 없음 / 만료 / 재사용 / 로그아웃됨', '로그인이 만료되었습니다. 다시 로그인해 주세요.')
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken = cookie(req, REFRESH_TOKEN_COOKIE);
    if (!refreshToken) throw new UnauthorizedException('로그인이 필요합니다.');
    try {
      const tokens = await this.authService.refresh(refreshToken);
      setAuthCookies(res, tokens, this.secureCookie);
      return new ApiResponse(true, '토큰이 재발급되었습니다.');
    } catch (error) {
      if (error instanceof UnauthorizedException) clearAuthCookies(res, this.secureCookie);
      throw error;
    }
  }

  @ApiOperation({ summary: '로그아웃', description: 'Redis 의 refresh 세션을 삭제하고, 현재 accessToken 을 만료 시까지 블랙리스트에 등록한 뒤 쿠키를 지웁니다.' })
  @ApiWrappedResponse(200, '로그아웃 완료', undefined, '로그아웃되었습니다.')
  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(cookie(req, ACCESS_TOKEN_COOKIE), cookie(req, REFRESH_TOKEN_COOKIE));
    clearAuthCookies(res, this.secureCookie);
    return new ApiResponse(true, '로그아웃되었습니다.');
  }

  @ApiOperation({
    summary: '비밀번호 변경 (로그인 상태)',
    description: '현재 비밀번호 확인 후 변경합니다. 모든 기기에서 로그아웃되고, 지금 기기에는 새 토큰을 발급해 로그인 상태를 유지합니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiWrappedResponse(200, '변경 완료 (Set-Cookie)', undefined, '비밀번호가 변경되었습니다. 다른 기기에서는 다시 로그인해야 해요.')
  @ApiErrorResponse(400, '현재 비밀번호 불일치 / 정책 위반 / 확인 불일치')
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @ApiErrorResponse(429, '확인 시도 초과')
  @UseGuards(JwtAuthGuard)
  @Patch('password')
  async changePassword(@CurrentMember() member: AuthMember, @Body() dto: ChangePasswordDTO, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.authService.changePassword(member, dto, cookie(req, REFRESH_TOKEN_COOKIE));
    if ('refreshToken' in tokens) setAuthCookies(res, tokens, this.secureCookie);
    else setAccessCookie(res, tokens, this.secureCookie);
    return new ApiResponse(true, '비밀번호가 변경되었습니다. 다른 기기에서는 다시 로그인해야 해요.');
  }

  @ApiOperation({
    summary: '이메일 인증 메일 (재)발송',
    description: '로그인한 본인 이메일로 일회성 인증 링크(30분)를 보냅니다. 60초에 1번, 1시간에 5번까지. 새로 보내면 이전 링크는 무효입니다. 인증하지 않아도 이용 제한은 없습니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '발송 요청 완료', undefined, '인증 메일을 보냈어요. 메일함을 확인해 주세요.')
  @ApiErrorResponse(400, '이메일 없는 계정', '계정에 이메일 주소가 없어 인증할 수 없어요.')
  @ApiErrorResponse(429, '재발송 제한', '인증 메일을 방금 보냈어요. 잠시 후 다시 요청해 주세요.')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('email-verification')
  async requestEmailVerification(@CurrentMember() member: AuthMember) {
    const r = await this.authService.requestEmailVerification(member);
    return new ApiResponse(true, r.alreadyVerified ? '이미 인증된 이메일이에요.' : '인증 메일을 보냈어요. 메일함을 확인해 주세요.', r);
  }

  @ApiOperation({ summary: '이메일 인증 확인', description: '메일 링크의 token 으로 인증합니다. 토큰은 한 번만 쓸 수 있고, 발급 후 이메일이 바뀌었으면 인증되지 않습니다. 로그인하지 않아도 됩니다.' })
  @ApiWrappedResponse(200, '인증 완료', undefined, '이메일 인증이 완료되었어요.')
  @ApiErrorResponse(400, '만료·재사용·형식 오류', '링크가 만료되었거나 이미 사용되었어요. 인증 메일을 다시 요청해 주세요.')
  @ApiErrorResponse(429, '요청 과다')
  @HttpCode(HttpStatus.OK)
  @Post('email-verification/confirm')
  async confirmEmailVerification(@Body() dto: EmailVerificationConfirmDTO, @Req() req: Request) {
    return new ApiResponse(true, '이메일 인증이 완료되었어요.', await this.authService.confirmEmailVerification(dto.token, req.ip ?? 'unknown'));
  }

  @ApiOperation({ summary: '다른 기기 모두 로그아웃', description: '지금 기기를 제외한 모든 로그인 세션을 끊습니다. 다른 기기의 accessToken 도 즉시 무효가 됩니다.' })
  @ApiCookieAuth('accessToken')
  @ApiWrappedResponse(200, '완료 (Set-Cookie)', undefined, '다른 기기에서 모두 로그아웃했어요.')
  @ApiErrorResponse(401, '로그인 필요 / 세션 만료', '로그인이 만료되었습니다. 다시 로그인해 주세요.')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('logout-others')
  async logoutOthers(@CurrentMember() member: AuthMember, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    setAccessCookie(res, await this.authService.logoutOtherDevices(member, cookie(req, REFRESH_TOKEN_COOKIE)), this.secureCookie);
    return new ApiResponse(true, '다른 기기에서 모두 로그아웃했어요.');
  }

  @ApiOperation({ summary: '탈퇴 전 확인', description: '탈퇴를 막는 사유(끝나지 않은 거래·잠긴 코인·운영 중인 모임)와 소멸될 코인을 알려 줍니다.' })
  @ApiCookieAuth('accessToken')
  @ApiWrappedResponse(200, '조회 성공', WithdrawalPreviewResponse)
  @ApiErrorResponse(401, '로그인 필요')
  @UseGuards(JwtAuthGuard)
  @Get('withdrawal')
  async withdrawalPreview(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '탈퇴 전 확인 정보입니다.', await this.withdrawalService.preview(member.id));
  }

  @ApiOperation({
    summary: '회원 탈퇴',
    description:
      '확인 문구 "탈퇴합니다" 필수, 이메일 가입 회원은 비밀번호도 필요합니다. 끝나지 않은 거래·잠긴 코인·운영 중인 모임이 있으면 409. ' +
      '남은 코인은 소멸(원장 기록)되고 개인정보는 비식별화됩니다. 거래·정산·채팅 기록은 보존됩니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiBody({ type: WithdrawDTO })
  @ApiWrappedResponse(200, '탈퇴 완료', undefined, '탈퇴가 완료되었어요.')
  @ApiErrorResponse(400, '확인 문구·비밀번호 누락')
  @ApiErrorResponse(401, '비밀번호 불일치 / 로그인 필요')
  @ApiErrorResponse(409, '탈퇴할 수 없는 상태')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('withdrawal')
  async withdraw(@CurrentMember() member: AuthMember, @Body() dto: WithdrawDTO, @Res({ passthrough: true }) res: Response) {
    await this.withdrawalService.withdraw(member, dto);
    clearAuthCookies(res, this.secureCookie);
    return new ApiResponse(true, '탈퇴가 완료되었어요. 그동안 TIMEMATE와 함께해 주셔서 고마워요.');
  }

  @ApiOperation({ summary: '내 정보 조회', description: '로그인 필요. accessToken 쿠키 또는 Authorization: Bearer 로 인증합니다.' })
  @ApiCookieAuth('accessToken')
  @ApiBearerAuth()
  @ApiWrappedResponse(200, '조회 성공', MemberResponse, '회원 조회에 성공했습니다.')
  @ApiErrorResponse(401, '로그인 필요 / 토큰 만료 / 로그아웃된 토큰', '로그인이 필요합니다.')
  @UseGuards(JwtAuthGuard)
  @Get('me')
  async me(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '회원 조회에 성공했습니다.', await this.authService.me(member.id));
  }

  @ApiOperation({ summary: '이메일 중복 확인', description: '회원가입 단계에서 사용합니다. IP 당 분당 30회로 제한됩니다.' })
  @ApiWrappedResponse(200, '확인 완료', AvailabilityResponse)
  @ApiErrorResponse(400, '이메일 형식 오류')
  @ApiErrorResponse(429, '요청 과다')
  @Get('check-email')
  async checkEmail(@Query() query: CheckEmailQuery, @Req() req: Request) {
    const available = await this.authService.checkEmail(query.memberEmail, req.ip ?? 'unknown');
    return new ApiResponse(true, available ? '사용할 수 있는 이메일입니다.' : '이미 가입된 이메일입니다.', { available });
  }

  @ApiOperation({ summary: '닉네임 중복 확인' })
  @ApiWrappedResponse(200, '확인 완료', AvailabilityResponse)
  @ApiErrorResponse(400, '닉네임 형식 오류')
  @ApiErrorResponse(429, '요청 과다')
  @Get('check-nickname')
  async checkNickname(@Query() query: CheckNicknameQuery, @Req() req: Request) {
    const available = await this.authService.checkNickname(query.memberNickname, req.ip ?? 'unknown');
    return new ApiResponse(true, available ? '사용할 수 있는 닉네임입니다.' : '이미 사용 중인 닉네임입니다.', { available });
  }

  @ApiOperation({
    summary: '비밀번호 재설정 요청',
    description:
      '가입 여부와 관계없이 항상 같은 응답을 반환합니다. 가입된 계정이면 재설정 링크(30분, 1회용)를 메일로 보냅니다 — STEP 16. 개발 환경(MAIL_DRIVER≠ses)에서는 실제 발송 대신 backend/.mail-outbox 에 저장합니다.',
  })
  @ApiWrappedResponse(200, '요청 접수', undefined, '입력하신 이메일로 가입된 계정이 있다면 재설정 안내가 발송됩니다.')
  @ApiErrorResponse(429, '요청 과다')
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDTO, @Req() req: Request) {
    await this.authService.forgotPassword(dto.memberEmail, req.ip ?? 'unknown');
    return new ApiResponse(true, '입력하신 이메일로 가입된 계정이 있다면 재설정 안내가 발송됩니다.');
  }

  @ApiOperation({ summary: '재설정 링크 유효성 확인', description: '토큰을 소모하지 않고 유효 여부만 확인합니다.' })
  @ApiWrappedResponse(200, '확인 완료', ResetTokenStatusResponse)
  @Get('reset-password/verify')
  async verifyResetToken(@Query() query: ResetTokenQuery) {
    const valid = await this.authService.verifyResetToken(query.token);
    return new ApiResponse(true, valid ? '유효한 링크입니다.' : '만료되었거나 이미 사용된 링크입니다.', { valid });
  }

  @ApiOperation({ summary: '비밀번호 재설정', description: '토큰은 1회만 사용할 수 있으며(30분 유효), 성공 시 모든 기기의 로그인 세션이 종료됩니다.' })
  @ApiWrappedResponse(200, '변경 완료', undefined, '비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.')
  @ApiErrorResponse(400, '토큰 만료·재사용 / 비밀번호 정책 위반 / 불일치', '링크가 만료되었거나 이미 사용되었습니다. 비밀번호 찾기를 다시 진행해 주세요.')
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDTO) {
    await this.authService.resetPassword(dto);
    return new ApiResponse(true, '비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.');
  }
}
