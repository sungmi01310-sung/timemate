import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  SOCIAL_PROVIDERS,
  type SocialProviderKey,
} from '../../config/social.constants.js';

/** 소셜 로그인 응답 (STEP 13) — 외부 토큰·공급자 사용자 ID 는 응답에 넣지 않는다 */

export class SocialProvidersResponse {
  @ApiProperty({
    example: true,
    description: '서버에 카카오 설정(Client ID·Callback URL)이 있는지',
  })
  kakao: boolean;
  @ApiProperty({ example: false })
  naver: boolean;
  @ApiProperty({ example: true })
  google: boolean;
}

export class SocialPendingResponse {
  @ApiProperty({ enum: SOCIAL_PROVIDERS })
  provider: SocialProviderKey;

  @ApiProperty({
    example: '민지',
    description:
      '공급자에서 받은 별명을 닉네임 규칙에 맞게 다듬은 추천값 (쓸 수 없으면 빈 문자열)',
  })
  suggestedNickname: string;

  @ApiPropertyOptional({
    example: 'mi***@gmail.com',
    nullable: true,
    description: '공급자가 인증한 이메일 (가운데 가림). 없으면 null',
  })
  maskedEmail: string | null;

  @ApiProperty({
    example: false,
    description:
      '같은 이메일로 가입된 TIMEMATE 계정이 이미 있음 → 자동 병합하지 않고 "기존 계정 로그인 후 연결" 또는 "이메일 없이 새 계정"을 고르게 한다',
  })
  emailConflict: boolean;

  @ApiProperty({
    example: '2026-12-23T19:00:00+09:00',
    description: '가입 대기 만료 시각',
  })
  expiresAt: string;
}

export class SocialAccountItem {
  @ApiProperty({ enum: SOCIAL_PROVIDERS })
  provider: SocialProviderKey;
  @ApiProperty({ example: true })
  connected: boolean;
  @ApiPropertyOptional({ example: '2026-12-23T18:40:00+09:00', nullable: true })
  linkedAt: string | null;
  @ApiProperty({
    example: true,
    description: '서버에 이 공급자 설정이 있어 연결을 시작할 수 있는지',
  })
  available: boolean;
}

export class SocialAccountsResponse {
  @ApiProperty({
    example: true,
    description: '이메일·비밀번호 로그인 수단이 있는지',
  })
  hasPassword: boolean;

  @ApiPropertyOptional({ example: 'mate@timemate.kr', nullable: true })
  memberEmail: string | null;

  @ApiProperty({
    example: 'KAKAO',
    description: '지금 세션이 로그인한 방식 (LOCAL·KAKAO·NAVER·GOOGLE)',
  })
  currentLoginMethod: string;

  @ApiProperty({
    example: 2,
    description:
      '남아 있는 로그인 수단 수 — 1이면 마지막 수단이라 해제할 수 없다',
  })
  loginMethodCount: number;

  @ApiProperty({ type: [SocialAccountItem] })
  accounts: SocialAccountItem[];
}
