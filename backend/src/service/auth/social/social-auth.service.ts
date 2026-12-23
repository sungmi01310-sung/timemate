import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuthProvider, MemberStatus, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuthService, type LoginTokens } from '../auth.service.js';
import { RedisService } from '../../redis/redis.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { WalletService } from '../../wallet/wallet.service.js';
import { MemberService } from '../../member/member.service.js';
import { MemberRepository } from '../../../repository/member/member.repository.js';
import {
  NICKNAME_REGEX,
  TERMS_VERSION,
} from '../../../config/auth.constants.js';
import {
  OAUTH_STATE_TTL,
  SOCIAL_PROVIDERS,
  SOCIAL_SIGNUP_TTL,
  type SocialErrorCode,
  type SocialProviderKey,
} from '../../../config/social.constants.js';
import {
  generateSecureToken,
  sha256,
} from '../../../common/util/token.util.js';
import { toKstIso } from '../../../common/util/kst-time.util.js';
import {
  SocialProviderError,
  SocialProviderRegistry,
  type SocialProfile,
} from './social-providers.js';
import type { SocialSignupDTO } from '../../../domain/dto/social.dto.js';
import type {
  SocialAccountsResponse,
  SocialPendingResponse,
} from '../../../domain/response/social.response.js';
import type { MemberResponse } from '../../../domain/response/member.response.js';
import type { AuthMember } from '../../../type/auth.type.js';

/** Redis oauth:state:* 에 저장하는 값 — 로그인 요청 1건 */
interface OAuthState {
  provider: SocialProviderKey;
  mode: 'login' | 'link';
  memberId?: number; // link 모드: 연결을 요청한 회원 (로그인 확인 후 저장)
  next: string;
  remember: boolean;
  bindingHash: string; // 브라우저 확인 쿠키의 해시
  codeVerifier?: string; // PKCE
  nonce?: string; // OpenID Connect
}

/** Redis oauth:signup:* 에 저장하는 값 — 가입 정보 입력 대기 */
interface PendingSignup {
  provider: SocialProviderKey;
  providerId: string;
  email: string | null; // 공급자가 인증한 이메일만
  name: string | null;
  nickname: string | null;
  expiresAt: number;
}

/** 흐름을 멈추고 프론트로 돌려보낼 오류 */
export class SocialFlowError extends Error {
  constructor(readonly code: SocialErrorCode) {
    super(code);
  }
}

export type CallbackResult =
  | { kind: 'login'; tokens: LoginTokens; next: string }
  | { kind: 'signup'; ticket: string }
  | { kind: 'linked'; provider: SocialProviderKey }
  | { kind: 'error'; code: SocialErrorCode; mode: 'login' | 'link' };

const stateKey = (state: string) => `oauth:state:${sha256(state)}`;
const signupKey = (ticket: string) => `oauth:signup:${sha256(ticket)}`;
const PROVIDER_ENUM: Record<SocialProviderKey, AuthProvider> = {
  kakao: AuthProvider.KAKAO,
  naver: AuthProvider.NAVER,
  google: AuthProvider.GOOGLE,
};

/** 로그인 후 이동할 경로는 서비스 내부 경로만 허용 (Open Redirect 방지) */
export function safeNextPath(next: string | undefined) {
  if (
    !next ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.startsWith('/\\') ||
    /[\r\n]/.test(next)
  )
    return '/';
  if (next.startsWith('/login') || next.startsWith('/signup')) return '/';
  return next.slice(0, 200);
}

/** 이메일 가운데 가리기: minji@gmail.com → mi***@gmail.com */
const maskEmail = (email: string) => {
  const [id, domain] = email.split('@');
  return `${id.slice(0, Math.min(2, id.length))}***@${domain}`;
};

/**
 * 소셜 로그인 공통 처리 (STEP 13)
 *
 * 카카오·네이버·구글 모두 이 서비스 하나를 거친다. 공급자마다 다른 부분(주소, 토큰 교환, 사용자 정보 형식)은
 * SocialProviderRegistry 의 각 클라이언트가 맡고, 여기서는 "우리 회원과 어떻게 연결할지"만 결정한다.
 *
 *  start    → state·PKCE·nonce 생성, Redis 에 10분 저장, 공급자 로그인 주소 반환
 *  callback → state 1회 소비(GETDEL) + 브라우저 확인 → 공급자 사용자 확인 →
 *             (연결된 계정) 로그인 / (처음) 가입 대기 / (link 모드) 내 계정에 연결
 *  signup   → 약관 동의·닉네임 입력 후 회원 + 소셜 계정 + 지갑(초기 3 TC) 을 한 트랜잭션으로 생성
 *
 * 이메일이 같다는 이유만으로 기존 계정과 합치지 않는다. 연결은 "그 계정으로 로그인한 상태"에서만 한다.
 */
@Injectable()
export class SocialAuthService {
  private readonly logger = new Logger(SocialAuthService.name);

  constructor(
    private readonly registry: SocialProviderRegistry,
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly memberRepository: MemberRepository,
    private readonly walletService: WalletService,
    private readonly authService: AuthService,
  ) {}

  providers() {
    return this.registry.status();
  }

  /* ── 1. 로그인 시작 ─────────────────────────────────── */

  async start(input: {
    provider: SocialProviderKey;
    mode: 'login' | 'link';
    memberId?: number;
    next?: string;
    remember: boolean;
    ip: string;
  }) {
    await this.assertRate(`oauth-start:${input.ip}`, 30, 60);
    const client = this.registry.get(input.provider);
    if (!client.configured()) throw new SocialFlowError('not_configured');
    if (input.mode === 'link' && !input.memberId)
      throw new SocialFlowError('login_required');

    const state = generateSecureToken();
    const binding = generateSecureToken();
    const codeVerifier = client.usesPkce ? generateSecureToken() : undefined;
    const nonce = client.usesNonce ? generateSecureToken() : undefined;
    const saved: OAuthState = {
      provider: input.provider,
      mode: input.mode,
      memberId: input.mode === 'link' ? input.memberId : undefined,
      next: safeNextPath(input.next),
      remember: input.remember,
      bindingHash: sha256(binding),
      codeVerifier,
      nonce,
    };
    await this.redis.setJson(stateKey(state), saved, OAUTH_STATE_TTL);

    const codeChallenge = codeVerifier
      ? createHash('sha256').update(codeVerifier).digest('base64url')
      : undefined;
    return {
      url: client.authorizeUrl({ state, codeChallenge, nonce }),
      binding,
    };
  }

  /* ── 2. 콜백 ───────────────────────────────────────── */

  async callback(input: {
    provider: SocialProviderKey;
    query: Record<string, unknown>;
    binding: string | undefined;
    ip: string;
  }): Promise<CallbackResult> {
    const q = (k: string) =>
      typeof input.query[k] === 'string'
        ? (input.query[k] as string)
        : undefined;
    const state = q('state');
    // state 는 성공·실패와 관계없이 꺼내는 순간 삭제된다 → 같은 콜백 URL 을 다시 열어도 처리되지 않는다
    const saved =
      state && state.length <= 100
        ? await this.redis.takeJson<OAuthState>(stateKey(state))
        : null;
    const mode = saved?.mode ?? 'login';
    const fail = (code: SocialErrorCode): CallbackResult => ({
      kind: 'error',
      code,
      mode,
    });

    if (!(await this.withinRate(`oauth-callback:${input.ip}`, 30, 60)))
      return fail('rate_limited');
    if (!saved || saved.provider !== input.provider) return fail('state');
    // 로그인을 시작한 브라우저인지 확인 (로그인 CSRF 방지)
    if (!input.binding || sha256(input.binding) !== saved.bindingHash)
      return fail('state');
    // 사용자가 로그인·동의를 취소 (공통: error=access_denied, 네이버는 error_description 동반)
    if (q('error')) return fail('cancelled');
    const code = q('code');
    if (!code || code.length > 2048) return fail('provider');

    let profile: SocialProfile;
    try {
      profile = await this.registry
        .get(input.provider)
        .fetchProfile({
          code,
          state: state!,
          codeVerifier: saved.codeVerifier,
          nonce: saved.nonce,
        });
    } catch (e) {
      if (e instanceof SocialProviderError) return fail('provider');
      throw e;
    }

    if (saved.mode === 'link') {
      try {
        await this.linkIdentity(
          saved.memberId!,
          input.provider,
          profile.providerId,
        );
        return { kind: 'linked', provider: input.provider };
      } catch (e) {
        if (e instanceof SocialFlowError) return fail(e.code);
        throw e;
      }
    }

    // 이미 연결된 소셜 계정 → 그 회원으로 로그인
    const linked = await this.memberRepository.findBySocial(
      profile.provider,
      profile.providerId,
    );
    if (linked) {
      if (linked.member.memberStatus !== MemberStatus.ACTIVE)
        return fail('account_unavailable');
      const tokens = await this.authService.login(
        {
          id: linked.member.id,
          memberEmail: linked.member.memberEmail,
          memberProvider: profile.provider,
          memberRole: linked.member.memberRole,
        },
        saved.remember,
      );
      return { kind: 'login', tokens, next: saved.next };
    }

    // 처음 보는 소셜 계정 → 회원을 바로 만들지 않고 약관 동의·닉네임 입력을 기다린다
    const ticket = generateSecureToken();
    const pending: PendingSignup = {
      provider: input.provider,
      providerId: profile.providerId,
      email: profile.email,
      name: profile.name,
      nickname: profile.nickname,
      expiresAt: Date.now() + SOCIAL_SIGNUP_TTL * 1000,
    };
    await this.redis.setJson(signupKey(ticket), pending, SOCIAL_SIGNUP_TTL);
    return { kind: 'signup', ticket };
  }

  /* ── 3. 신규 가입 ──────────────────────────────────── */

  async pending(ticket: string | undefined): Promise<SocialPendingResponse> {
    const p = await this.loadPending(ticket);
    return {
      provider: p.provider,
      suggestedNickname: await this.suggestNickname(p),
      maskedEmail: p.email ? maskEmail(p.email) : null,
      emailConflict: p.email
        ? await this.memberRepository.existsByEmail(p.email)
        : false,
      expiresAt: toKstIso(new Date(p.expiresAt)),
    };
  }

  /**
   * 가입 완료 — 회원 + 소셜 로그인 수단 + 지갑·초기 코인을 한 트랜잭션으로
   * - 같은 소셜 계정으로 동시에 두 번 가입: (provider, providerId) UNIQUE → 한 건만 성공, 나머지 409
   * - 초기 코인: 회원 id 기준 멱등 키(grant:initial:{id})라 재로그인·중복 요청으로 다시 지급되지 않는다
   * - 같은 이메일의 기존 회원이 있으면 이메일 없이 만든다 (자동 병합 X, 이메일 UNIQUE 도 지킴)
   */
  async completeSignup(
    ticket: string | undefined,
    dto: SocialSignupDTO,
    ip: string,
  ): Promise<{ member: MemberResponse; tokens: LoginTokens }> {
    await this.assertRate(`social-signup:${ip}`, 10, 900);
    const p = await this.loadPending(ticket);
    if (await this.memberRepository.existsByNickname(dto.memberNickname))
      throw new ConflictException('이미 사용 중인 닉네임입니다.');
    const email =
      p.email && !(await this.memberRepository.existsByEmail(p.email))
        ? p.email
        : null;

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const member = await this.memberRepository.createSocialMember(
          {
            provider: PROVIDER_ENUM[p.provider],
            providerId: p.providerId,
            memberEmail: email,
            memberName: p.name ?? p.nickname ?? dto.memberNickname,
            memberNickname: dto.memberNickname,
            termsVersion: TERMS_VERSION,
            marketingAgreed: dto.agreeMarketing === true,
          },
          tx,
        );
        await this.walletService.grantInitial(tx, member.id);
        return member;
      });
    } catch (e) {
      throw this.translateUnique(e);
    }
    await this.redis.deleteKey(signupKey(ticket!));
    const tokens = await this.authService.login(
      {
        id: created.id,
        memberEmail: created.memberEmail,
        memberProvider: PROVIDER_ENUM[p.provider],
        memberRole: created.memberRole,
      },
      false,
    );
    return { member: MemberService.toResponse(created), tokens };
  }

  /** 가입 대기 중인 소셜 계정을 "지금 로그인한 기존 계정"에 연결 — 같은 이메일 계정이 있을 때의 안전한 연결 경로 */
  async linkPending(ticket: string | undefined, member: AuthMember) {
    const p = await this.loadPending(ticket);
    try {
      await this.linkIdentity(member.id, p.provider, p.providerId);
    } catch (e) {
      if (e instanceof SocialFlowError) throw this.flowToHttp(e.code);
      throw e;
    }
    await this.redis.deleteKey(signupKey(ticket!));
    return this.accounts(member);
  }

  async cancelPending(ticket: string | undefined) {
    if (ticket) await this.redis.deleteKey(signupKey(ticket));
  }

  /* ── 4. 계정 관리 ──────────────────────────────────── */

  async accounts(member: AuthMember): Promise<SocialAccountsResponse> {
    const rows = await this.memberRepository.listAuthAccounts(member.id);
    const configured = this.registry.status();
    return {
      hasPassword: rows.some((r) => r.memberProvider === AuthProvider.LOCAL),
      memberEmail: member.memberEmail,
      currentLoginMethod: member.provider ?? 'LOCAL',
      loginMethodCount: rows.length,
      accounts: SOCIAL_PROVIDERS.map((key) => {
        const row = rows.find((r) => r.memberProvider === PROVIDER_ENUM[key]);
        return {
          provider: key,
          connected: Boolean(row),
          linkedAt: row ? toKstIso(row.linkedAt) : null,
          available: configured[key],
        };
      }),
    };
  }

  /**
   * 연결 해제 — 마지막 로그인 수단은 해제할 수 없다
   * 회원 행을 잠가(FOR UPDATE) 두 수단을 동시에 해제하는 요청이 둘 다 통과하지 못하게 한다.
   * 거래·코인·채팅·커뮤니티 데이터는 회원에 붙어 있으므로 영향이 없다.
   */
  async unlink(member: AuthMember, provider: SocialProviderKey) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tbl_member WHERE id = ${member.id} FOR UPDATE`;
      const rows = await tx.authAccount.findMany({
        where: { memberId: member.id },
        select: { id: true, memberProvider: true },
      });
      const target = rows.find(
        (r) => r.memberProvider === PROVIDER_ENUM[provider],
      );
      if (!target)
        throw new NotFoundException('연결되지 않은 소셜 계정입니다.');
      if (rows.length <= 1) {
        throw new ConflictException(
          '마지막 로그인 수단은 해제할 수 없어요. 다른 소셜 계정을 먼저 연결해 주세요.',
        );
      }
      await tx.authAccount.delete({ where: { id: target.id } });
    });
    return this.accounts(member);
  }

  /* ── 내부 ──────────────────────────────────────────── */

  /** 소셜 계정을 회원에 연결 — (provider, providerId)·(memberId, provider) UNIQUE 가 최종 방어선 */
  private async linkIdentity(
    memberId: number,
    provider: SocialProviderKey,
    providerId: string,
  ) {
    const memberProvider = PROVIDER_ENUM[provider];
    const owner = await this.memberRepository.findBySocial(
      memberProvider,
      providerId,
    );
    if (owner) {
      if (owner.memberId === memberId) return; // 이미 내 계정에 연결됨 (멱등)
      throw new SocialFlowError('linked_to_other');
    }
    const me = await this.memberRepository.findStatusById(memberId);
    if (!me || me.memberStatus !== MemberStatus.ACTIVE)
      throw new SocialFlowError('account_unavailable');
    try {
      await this.prisma.authAccount.create({
        data: { memberId, memberProvider, memberProviderId: providerId },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        const again = await this.memberRepository.findBySocial(
          memberProvider,
          providerId,
        );
        if (again?.memberId === memberId) return;
        throw new SocialFlowError(
          again ? 'linked_to_other' : 'provider_already_linked',
        );
      }
      throw e;
    }
  }

  private async loadPending(
    ticket: string | undefined,
  ): Promise<PendingSignup> {
    const p =
      ticket && ticket.length <= 100
        ? await this.redis.getJson<PendingSignup>(signupKey(ticket))
        : null;
    if (!p)
      throw new BadRequestException(
        '소셜 가입 정보가 만료되었어요. 처음부터 다시 시도해 주세요.',
      );
    return p;
  }

  /** 공급자 별명 → 닉네임 규칙(2~20자, 한글·영문·숫자·_)에 맞게 다듬고, 이미 쓰이고 있으면 빈 값 */
  private async suggestNickname(p: PendingSignup) {
    const raw = (p.nickname ?? p.name ?? '')
      .replace(/\s+/g, '_')
      .replace(/[^가-힣A-Za-z0-9_]/g, '')
      .slice(0, 20);
    if (!NICKNAME_REGEX.test(raw)) return '';
    return (await this.memberRepository.existsByNickname(raw)) ? '' : raw;
  }

  private translateUnique(e: unknown) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === 'P2002'
    ) {
      const target = JSON.stringify(
        (e.meta as { target?: unknown } | undefined)?.target ?? '',
      );
      if (/Nickname/i.test(target))
        return new ConflictException('이미 사용 중인 닉네임입니다.');
      if (/Provider/i.test(target))
        return new ConflictException(
          '이미 가입된 소셜 계정이에요. 다시 로그인해 주세요.',
        );
      return new ConflictException('이미 가입된 이메일입니다.');
    }
    return e;
  }

  private flowToHttp(code: SocialErrorCode) {
    const messages: Partial<Record<SocialErrorCode, string>> = {
      linked_to_other:
        '이 소셜 계정은 이미 다른 TIMEMATE 계정에 연결되어 있어요.',
      provider_already_linked:
        '이미 같은 서비스의 다른 계정이 연결되어 있어요. 기존 연결을 해제한 뒤 다시 시도해 주세요.',
      account_unavailable: '사용할 수 없는 계정입니다.',
    };
    return new ConflictException(
      messages[code] ?? '소셜 계정을 연결하지 못했어요.',
    );
  }

  private async withinRate(key: string, limit: number, windowSeconds: number) {
    return (await this.redis.increment(key, windowSeconds)) <= limit;
  }

  private async assertRate(key: string, limit: number, windowSeconds: number) {
    if (!(await this.withinRate(key, limit, windowSeconds))) {
      throw new HttpException(
        '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
