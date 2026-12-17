import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus, CoinLockStatus, DisputeReason, DisputeStatus, MeetingType, TalentCategory, TalentStatus } from '@prisma/client';

export class BookingMemberResponse {
  @ApiProperty({ example: 3 })
  id: number;

  @ApiProperty({ example: '민지메이트' })
  nickname: string;

  @ApiPropertyOptional({ example: null, nullable: true })
  profileImageUrl: string | null;
}

export class BookingTalentResponse {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: '왕초보를 위한 프리미어 프로 영상 편집', description: '신청 시점의 제목' })
  title: string;

  @ApiProperty({ enum: TalentCategory })
  category: TalentCategory;

  @ApiPropertyOptional({ nullable: true })
  imageUrl: string | null;

  @ApiProperty({ enum: TalentStatus, description: '현재 재능 상태 (INACTIVE 면 비활성화됨)' })
  status: TalentStatus;
}

export class BookingActionsResponse {
  @ApiProperty({ example: false, description: '수락 가능 (제공자 + PENDING + 시작 전)' })
  canAccept: boolean;

  @ApiProperty({ example: false, description: '거절 가능 (제공자 + PENDING)' })
  canReject: boolean;

  @ApiProperty({ example: false, description: '거래 확정 가능 (신청자 + ACCEPTED + 시작 전) — 확정 시 코인 LOCK' })
  canConfirm: boolean;

  @ApiProperty({ example: true, description: '취소 가능 (시작 전 + [신청자: PENDING·ACCEPTED·CONFIRMED] / [제공자: CONFIRMED])' })
  canCancel: boolean;

  @ApiProperty({ example: false, description: '완료 확인 가능 (당사자 + CONFIRMED + 시작 시각 이후 + 본인 미확인)' })
  canComplete: boolean;

  @ApiProperty({ example: false, description: '문제 신고 가능 (당사자 + CONFIRMED + 시작 시각 이후 + 본인 미확인)' })
  canDispute: boolean;
}

export class BookingCoinLockResponse {
  @ApiProperty({ example: 2 })
  amount: number;

  @ApiProperty({ enum: CoinLockStatus, description: 'LOCKED(잠금) / RELEASED(취소로 반환) / SETTLED(정산 완료)' })
  status: CoinLockStatus;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  lockedAt: string;

  @ApiPropertyOptional({ nullable: true })
  releasedAt: string | null;

  @ApiPropertyOptional({ nullable: true })
  settledAt: string | null;
}

export class BookingSettlementResponse {
  @ApiProperty({ example: 2 })
  amount: number;

  @ApiProperty({ example: '2026-12-22T21:10:00+09:00' })
  settledAt: string;
}

export class BookingDisputeResponse {
  @ApiProperty({ enum: DisputeReason })
  reason: DisputeReason;

  @ApiProperty({ example: '약속 시간에 연락이 없었어요.' })
  description: string;

  @ApiProperty({ enum: DisputeStatus, description: 'OPEN(접수·정산 보류) / RESOLVED(운영자 처리 — 아직 미구현)' })
  status: DisputeStatus;

  @ApiProperty({ example: true, description: '내가 신고했는지' })
  reportedByMe: boolean;

  @ApiProperty({ example: '2026-12-22T21:30:00+09:00' })
  createdAt: string;
}

export class BookingResponse {
  @ApiProperty({ example: 10 })
  id: number;

  @ApiProperty({ enum: BookingStatus, example: BookingStatus.PENDING, description: 'PENDING(수락 대기) → ACCEPTED(수락됨) → CONFIRMED(예약 확정·코인 잠금) → COMPLETED(정산 완료) / REJECTED / CANCELLED / DISPUTED(문제 신고·정산 보류). 진행 중은 DB 상태가 아니라 시작 시각이 지난 CONFIRMED' })
  status: BookingStatus;

  @ApiProperty({ enum: ['REQUESTER', 'PROVIDER'], description: '조회한 회원의 역할' })
  role: 'REQUESTER' | 'PROVIDER';

  @ApiProperty({ type: BookingTalentResponse })
  talent: BookingTalentResponse;

  @ApiProperty({ type: BookingMemberResponse })
  requester: BookingMemberResponse;

  @ApiProperty({ type: BookingMemberResponse })
  provider: BookingMemberResponse;

  @ApiProperty({ example: '2026-12-22T19:00:00+09:00' })
  startAt: string;

  @ApiProperty({ example: '2026-12-22T21:00:00+09:00' })
  endAt: string;

  @ApiProperty({ example: 120 })
  durationMinutes: number;

  @ApiProperty({ example: 2, description: '신청 시점에 서버가 계산한 필요 코인 (거래 확정 시 이 금액만큼 잠금)' })
  requiredTimeCoin: number;

  @ApiProperty({ enum: MeetingType })
  meetingType: MeetingType;

  @ApiPropertyOptional({ nullable: true })
  location: string | null;

  @ApiProperty({ example: '컷 편집을 빠르게 하는 방법이 궁금해요!' })
  message: string;

  @ApiPropertyOptional({ nullable: true, example: null })
  rejectReason: string | null;

  @ApiPropertyOptional({ nullable: true, description: '거래 확정(코인 LOCK) 시각' })
  confirmedAt: string | null;

  @ApiPropertyOptional({ nullable: true, description: '신청자 완료 확인 시각' })
  requesterCompletedAt: string | null;

  @ApiPropertyOptional({ nullable: true, description: '제공자 완료 확인 시각' })
  providerCompletedAt: string | null;

  @ApiPropertyOptional({ nullable: true, description: '정산 완료 시각' })
  completedAt: string | null;

  @ApiPropertyOptional({ nullable: true })
  cancelledAt: string | null;

  @ApiPropertyOptional({ type: BookingCoinLockResponse, nullable: true, description: '확정 전이면 null' })
  coinLock: BookingCoinLockResponse | null;

  @ApiPropertyOptional({ type: BookingSettlementResponse, nullable: true })
  settlement: BookingSettlementResponse | null;

  @ApiPropertyOptional({ type: BookingDisputeResponse, nullable: true })
  dispute: BookingDisputeResponse | null;

  @ApiProperty({ type: BookingActionsResponse })
  actions: BookingActionsResponse;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  updatedAt: string;
}

export class BookingHistoryResponse {
  @ApiPropertyOptional({ enum: BookingStatus, nullable: true, description: '최초 신청이면 null' })
  previousStatus: BookingStatus | null;

  @ApiProperty({ enum: BookingStatus })
  newStatus: BookingStatus;

  @ApiProperty({ type: BookingMemberResponse })
  changedBy: BookingMemberResponse;

  @ApiPropertyOptional({ nullable: true })
  reason: string | null;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;
}

export class BookingDetailResponse extends BookingResponse {
  @ApiProperty({ type: [BookingHistoryResponse] })
  histories: BookingHistoryResponse[];
}

export class BookingPageResponse {
  @ApiProperty({ type: [BookingResponse] })
  items: BookingResponse[];

  @ApiProperty({ example: 3 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 10 })
  pageSize: number;

  @ApiProperty({ example: 1 })
  totalPages: number;
}
