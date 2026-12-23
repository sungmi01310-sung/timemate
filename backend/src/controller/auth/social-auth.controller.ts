import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiCookieAuth,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import {
  SocialAuthService,
  SocialFlowError,
  type CallbackResult,
} from '../../service/auth/social/social-auth.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../module/auth/guard/optional-jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import {
  ApiErrorResponse,
  ApiWrappedResponse,
} from '../../common/swagger/api-wrapped-response.js';
import {
  SocialProviderParam,
  SocialSignupDTO,
  SocialStartQuery,
} from '../../domain/dto/social.dto.js';
import {
  SocialAccountsResponse,
  SocialPendingResponse,
  SocialProvidersResponse,
} from '../../domain/response/social.response.js';
import { MemberResponse } from '../../domain/response/member.response.js';
import {
  OAUTH_BINDING_COOKIE,
  OAUTH_STATE_TTL,
  SOCIAL_COOKIE_PATH,
  SOCIAL_SIGNUP_COOKIE,
  SOCIAL_SIGNUP_TTL,
  type SocialProviderKey,
} from '../../config/social.constants.js';
import type { AuthMember } from '../../type/auth.type.js';
import { setAuthCookies } from './auth-cookie.js';

const cookie = (req: Request, name: string) =>
  (req.cookies as Record<string, string | undefined> | undefined)?.[name];

/**
 * 소셜 로그인 API — /api/auth/* (STEP 13)
 *
 * 브라우저가 "페이지 이동"으로 여는 주소 (fetch 아님):
 *   GET /auth/{kakao|naver|google}            → 공급자 로그인 화면으로 302
 *   GET /auth/{kakao|naver|google}/callback   → 공급자가 돌려보내는 주소. 처리 후 프론트 화면으로 302
 * 결과는 쿠키(우리 JWT)와 프론트 주소의 "결과 코드"로만 전달한다. 토큰은 URL 에 싣지 않는다.
 *
 * fetch 로 부르는 API:
 *   GET  /auth/social/providers, GET /auth/social/pending, POST /auth/social/signup, POST /auth/social/link-pending,
 *   DELETE /auth/social/pending, GET /auth/social-accounts, DELETE /auth/social-accounts/:provider
 */
@ApiTags('Auth (인증)')
@Controller('auth')
export class SocialAuthController {
  private readonly secure: boolean;
  private readonly web: string;

  constructor(
    private readonly social: SocialAuthService,
    config: ConfigService,
  ) {
    this.secure = config.get<string>('COOKIE_SECURE') === 'true';
    this.web = config
      .get<string>('WEB_ORIGIN', 'http://localhost:3100')
      .split(',')[0]
      .trim();
  }

  /** 소셜용 임시 쿠키 — HttpOnly, SameSite=Lax(공급자에서 돌아오는 "페이지 이동"에는 실림), 인증 API 경로에만 */
  private tempCookie(maxAgeSec: number): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.secure,
      path: SOCIAL_COOKIE_PATH,
      maxAge: maxAgeSec * 1000,
    };
  }

  @ApiOperation({
    summary: '소셜 로그인 설정 현황',
    description:
      '서버에 각 공급자 설정이 있는지 알려 줍니다. 설정이 없으면 화면에서 버튼을 비활성화합니다. 비밀값은 포함하지 않습니다.',
  })
  @ApiWrappedResponse(200, '조회 성공', SocialProvidersResponse)
  @Get('social/providers')
  providers() {
    return new ApiResponse(
      true,
      '요청이 완료되었습니다.',
      this.social.providers(),
    );
  }

  /* ── 로그인 시작 (공급자별 주소는 명시적으로 나눠 기존 /auth/me 등과 겹치지 않게) ── */

  @ApiOperation({
    summary: '카카오 로그인 시작 (페이지 이동)',
    description:
      'state·브라우저 확인 쿠키를 만든 뒤 카카오 로그인 화면으로 302 이동합니다. mode=link 는 로그인한 상태에서만 가능합니다.',
  })
  @UseGuards(OptionalJwtAuthGuard)
  @Get('kakao')
  kakao(
    @Query() q: SocialStartQuery,
    @Req() req: Request,
    @Res() res: Response,
    @CurrentMember() member?: AuthMember,
  ) {
    return this.start('kakao', q, req, res, member);
  }

  @ApiOperation({ summary: '네이버 로그인 시작 (페이지 이동)' })
  @UseGuards(OptionalJwtAuthGuard)
  @Get('naver')
  naver(
    @Query() q: SocialStartQuery,
    @Req() req: Request,
    @Res() res: Response,
    @CurrentMember() member?: AuthMember,
  ) {
    return this.start('naver', q, req, res, member);
  }

  @ApiOperation({
    summary: 'Google 로그인 시작 (페이지 이동)',
    description: 'OpenID Connect + PKCE(S256) + nonce 를 사용합니다.',
  })
  @UseGuards(OptionalJwtAuthGuard)
  @Get('google')
  google(
    @Query() q: SocialStartQuery,
    @Req() req: Request,
    @Res() res: Response,
    @CurrentMember() member?: AuthMember,
  ) {
    return this.start('google', q, req, res, member);
  }

  /* ── 콜백 (공급자가 쿼리를 자유롭게 붙이므로 DTO 대신 원본 쿼리를 서비스에서 검사) ── */

  @ApiExcludeEndpoint()
  @Get('kakao/callback')
  kakaoCallback(@Req() req: Request, @Res() res: Response) {
    return this.callback('kakao', req, res);
  }

  @ApiExcludeEndpoint()
  @Get('naver/callback')
  naverCallback(@Req() req: Request, @Res() res: Response) {
    return this.callback('naver', req, res);
  }

  @ApiExcludeEndpoint()
  @Get('google/callback')
  googleCallback(@Req() req: Request, @Res() res: Response) {
    return this.callback('google', req, res);
  }

  /* ── 신규 가입 ── */

  @ApiOperation({
    summary: '소셜 가입 대기 정보',
    description:
      '처음 소셜 로그인한 사용자의 추천 닉네임·인증된 이메일(가림)·같은 이메일 계정 존재 여부. 가입 대기 쿠키가 있어야 합니다.',
  })
  @ApiWrappedResponse(200, '조회 성공', SocialPendingResponse)
  @ApiErrorResponse(
    400,
    '가입 대기 정보 없음·만료',
    '소셜 가입 정보가 만료되었어요. 처음부터 다시 시도해 주세요.',
  )
  @Get('social/pending')
  async pending(@Req() req: Request) {
    return new ApiResponse(
      true,
      '요청이 완료되었습니다.',
      await this.social.pending(cookie(req, SOCIAL_SIGNUP_COOKIE)),
    );
  }

  @ApiOperation({
    summary: '소셜 가입 완료',
    description:
      '닉네임·약관 동의를 받아 회원을 만들고 로그인 쿠키를 설정합니다. 초기 Time Coin 은 회원당 한 번만 지급됩니다. 같은 이메일의 기존 계정이 있으면 이메일 없이 새 계정을 만듭니다(자동 병합하지 않음).',
  })
  @ApiWrappedResponse(
    201,
    '가입 완료 (Set-Cookie)',
    MemberResponse,
    '가입이 완료되었어요.',
  )
  @ApiErrorResponse(400, '입력값 오류 / 약관 미동의 / 가입 대기 만료')
  @ApiErrorResponse(409, '닉네임 중복 / 이미 가입된 소셜 계정')
  @HttpCode(HttpStatus.CREATED)
  @Post('social/signup')
  async signup(
    @Body() dto: SocialSignupDTO,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { member, tokens } = await this.social.completeSignup(
      cookie(req, SOCIAL_SIGNUP_COOKIE),
      dto,
      req.ip ?? 'unknown',
    );
    setAuthCookies(res, tokens, this.secure);
    res.clearCookie(SOCIAL_SIGNUP_COOKIE, {
      ...this.tempCookie(0),
      maxAge: undefined,
    });
    return new ApiResponse(true, '가입이 완료되었어요.', member);
  }

  @ApiOperation({
    summary: '가입 대기 중인 소셜 계정을 내 계정에 연결',
    description:
      '같은 이메일의 기존 계정이 있을 때, 그 계정으로 로그인한 뒤 호출합니다. 로그인(본인 확인)이 곧 연결 동의입니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiWrappedResponse(200, '연결 완료', SocialAccountsResponse)
  @ApiErrorResponse(
    409,
    '이미 다른 계정에 연결된 소셜 계정 / 같은 공급자 계정이 이미 연결됨',
  )
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('social/link-pending')
  async linkPending(
    @CurrentMember() member: AuthMember,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.social.linkPending(
      cookie(req, SOCIAL_SIGNUP_COOKIE),
      member,
    );
    res.clearCookie(SOCIAL_SIGNUP_COOKIE, {
      ...this.tempCookie(0),
      maxAge: undefined,
    });
    return new ApiResponse(true, '소셜 계정을 연결했어요.', data);
  }

  @ApiOperation({
    summary: '소셜 가입 취소',
    description: '가입 대기 정보를 지웁니다.',
  })
  @ApiWrappedResponse(200, '취소 완료')
  @HttpCode(HttpStatus.OK)
  @Delete('social/pending')
  async cancelPending(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.social.cancelPending(cookie(req, SOCIAL_SIGNUP_COOKIE));
    res.clearCookie(SOCIAL_SIGNUP_COOKIE, {
      ...this.tempCookie(0),
      maxAge: undefined,
    });
    return new ApiResponse(true, '소셜 가입을 취소했어요.');
  }

  /* ── 계정 관리 ── */

  @ApiOperation({
    summary: '내 로그인 수단',
    description:
      '이메일·비밀번호 여부와 카카오·네이버·Google 연결 상태, 지금 로그인한 방식을 DB 에서 조회합니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiWrappedResponse(200, '조회 성공', SocialAccountsResponse)
  @ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
  @UseGuards(JwtAuthGuard)
  @Get('social-accounts')
  async accounts(@CurrentMember() member: AuthMember) {
    return new ApiResponse(
      true,
      '요청이 완료되었습니다.',
      await this.social.accounts(member),
    );
  }

  @ApiOperation({
    summary: '소셜 계정 연결 해제',
    description:
      '마지막 로그인 수단은 해제할 수 없습니다. 거래·코인·채팅·커뮤니티 데이터는 그대로 유지됩니다.',
  })
  @ApiCookieAuth('accessToken')
  @ApiWrappedResponse(200, '해제 완료', SocialAccountsResponse)
  @ApiErrorResponse(404, '연결되지 않은 공급자')
  @ApiErrorResponse(
    409,
    '마지막 로그인 수단',
    '마지막 로그인 수단은 해제할 수 없어요. 다른 소셜 계정을 먼저 연결해 주세요.',
  )
  @UseGuards(JwtAuthGuard)
  @Delete('social-accounts/:provider')
  async unlink(
    @CurrentMember() member: AuthMember,
    @Param() p: SocialProviderParam,
  ) {
    return new ApiResponse(
      true,
      '연결을 해제했어요.',
      await this.social.unlink(member, p.provider),
    );
  }

  /* ── 내부 ── */

  private async start(
    provider: SocialProviderKey,
    q: SocialStartQuery,
    req: Request,
    res: Response,
    member?: AuthMember,
  ) {
    const mode = q.mode ?? 'login';
    try {
      const { url, binding } = await this.social.start({
        provider,
        mode,
        memberId: member?.id,
        next: q.next,
        remember: q.remember === '1',
        ip: req.ip ?? 'unknown',
      });
      res.cookie(
        OAUTH_BINDING_COOKIE,
        binding,
        this.tempCookie(OAUTH_STATE_TTL),
      );
      res.redirect(302, url);
    } catch (e) {
      if (e instanceof SocialFlowError)
        return res.redirect(302, this.errorUrl(mode, provider, e.code));
      if (
        e instanceof Error &&
        'getStatus' in e &&
        (e as { getStatus: () => number }).getStatus() === 429
      ) {
        return res.redirect(302, this.errorUrl(mode, provider, 'rate_limited'));
      }
      throw e;
    }
  }

  private async callback(
    provider: SocialProviderKey,
    req: Request,
    res: Response,
  ) {
    const result: CallbackResult = await this.social.callback({
      provider,
      query: req.query as Record<string, unknown>,
      binding: cookie(req, OAUTH_BINDING_COOKIE),
      ip: req.ip ?? 'unknown',
    });
    res.clearCookie(OAUTH_BINDING_COOKIE, {
      ...this.tempCookie(0),
      maxAge: undefined,
    });

    switch (result.kind) {
      case 'login':
        setAuthCookies(res, result.tokens, this.secure);
        return res.redirect(302, `${this.web}${result.next}`);
      case 'signup':
        res.cookie(
          SOCIAL_SIGNUP_COOKIE,
          result.ticket,
          this.tempCookie(SOCIAL_SIGNUP_TTL),
        );
        return res.redirect(302, `${this.web}/signup/social`);
      case 'linked':
        return res.redirect(
          302,
          `${this.web}/my/settings?social=linked&provider=${provider}`,
        );
      case 'error':
        return res.redirect(
          302,
          this.errorUrl(result.mode, provider, result.code),
        );
    }
  }

  /** 오류는 코드만 프론트로 (화면 문구는 프론트가 정함). 연결 시도였다면 설정 화면으로 */
  private errorUrl(
    mode: 'login' | 'link',
    provider: SocialProviderKey,
    code: string,
  ) {
    const page = mode === 'link' ? '/my/settings' : '/login';
    return `${this.web}${page}?social_error=${encodeURIComponent(code)}&provider=${provider}`;
  }
}
