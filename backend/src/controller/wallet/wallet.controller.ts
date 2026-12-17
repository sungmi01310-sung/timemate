import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { WalletQueryService } from '../../service/wallet/wallet-query.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { WalletHistoryQuery, WalletStatisticsQuery } from '../../domain/dto/wallet.dto.js';
import { LedgerPageResponse, WalletResponse, WalletStatisticsResponse, WalletSummaryResponse } from '../../domain/response/wallet.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * Time Coin 지갑 API — /api/wallet/me/*  (조회 전용)
 * 대상은 항상 JWT 의 회원 본인. URL 로 다른 회원 ID 를 받지 않으므로 타인 지갑은 조회할 수 없다.
 * 잔액을 바꾸는 API 는 없다 — 잔액은 거래 확정·취소·정산 트랜잭션 안에서만 바뀐다.
 */
@ApiTags('Wallet (Time Coin 지갑)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
@Controller('wallet/me')
export class WalletController {
  constructor(private readonly walletQuery: WalletQueryService) {}

  @ApiOperation({ summary: '내 지갑', description: '사용 가능·잠금·총 보유·누적 적립·누적 사용 (정수 TC)' })
  @ApiWrappedResponse(200, '지갑', WalletResponse)
  @Get()
  async me(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '내 지갑입니다.', await this.walletQuery.me(member.id));
  }

  @ApiOperation({ summary: '코인 원장 내역', description: '최신순. 유형·기간(KST) 필터, 페이지네이션' })
  @ApiWrappedResponse(200, '원장', LedgerPageResponse)
  @ApiErrorResponse(400, '필터 값 오류')
  @Get('history')
  async history(@CurrentMember() member: AuthMember, @Query() query: WalletHistoryQuery) {
    return new ApiResponse(true, '코인 내역입니다.', await this.walletQuery.history(member.id, query));
  }

  @ApiOperation({ summary: '코인 활동 요약', description: '이번 달 적립·사용(정산 기준), 누적 제공·이용 시간(완료 거래)' })
  @ApiWrappedResponse(200, '요약', WalletSummaryResponse)
  @Get('summary')
  async summary(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '코인 활동 요약입니다.', await this.walletQuery.summary(member.id));
  }

  @ApiOperation({ summary: '기간별 적립·사용 통계', description: 'range=7d|30d|90d, KST 날짜별' })
  @ApiWrappedResponse(200, '통계', WalletStatisticsResponse)
  @Get('statistics')
  async statistics(@CurrentMember() member: AuthMember, @Query() query: WalletStatisticsQuery) {
    return new ApiResponse(true, '코인 통계입니다.', await this.walletQuery.statistics(member.id, query));
  }
}
