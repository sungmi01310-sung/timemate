import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationCategory } from '@prisma/client';

export class NotificationActorResponse {
  @ApiProperty({ example: 7 })
  id: number;

  @ApiProperty({ example: '디자인하는곰' })
  nickname: string;

  @ApiPropertyOptional({ example: '/uploads/profile/7.webp', nullable: true, type: String })
  profileImageUrl: string | null;
}

export class NotificationResponse {
  @ApiProperty({ example: 41 })
  id: number;

  @ApiProperty({ enum: NotificationCategory })
  category: NotificationCategory;

  @ApiProperty({ example: 'BOOKING_ACCEPTED', description: '세부 종류 (화면 아이콘용)' })
  type: string;

  @ApiProperty({ example: '신청이 수락됐어요' })
  title: string;

  @ApiProperty({ example: '디자인하는곰님이 「포토샵 기초」 신청을 수락했어요.' })
  content: string;

  @ApiPropertyOptional({ example: 'BOOKING', nullable: true, type: String })
  referenceType: string | null;

  @ApiPropertyOptional({ example: 12, nullable: true, type: Number })
  referenceId: number | null;

  @ApiPropertyOptional({ example: '/bookings/12', nullable: true, type: String, description: '눌렀을 때 이동할 화면 (서비스 내부 경로만)' })
  linkUrl: string | null;

  @ApiPropertyOptional({ type: NotificationActorResponse, nullable: true })
  actor: NotificationActorResponse | null;

  @ApiProperty({ example: false })
  read: boolean;

  @ApiPropertyOptional({ example: null, nullable: true, type: String })
  readAt: string | null;

  @ApiProperty({ example: '2026-12-20T14:03:00+09:00' })
  createdAt: string;
}

export class NotificationPageResponse {
  @ApiProperty({ type: [NotificationResponse] })
  items: NotificationResponse[];

  @ApiProperty({ example: 3 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  pageSize: number;

  @ApiProperty({ example: 1 })
  totalPages: number;

  @ApiProperty({ example: 2, description: '읽지 않은 알림 수 (필터와 무관)' })
  unreadCount: number;
}

export class NotificationUnreadCountResponse {
  @ApiProperty({ example: 2 })
  unreadCount: number;
}

export class NotificationReadResponse {
  @ApiProperty({ example: 41 })
  id: number;

  @ApiProperty({ example: '2026-12-20T14:05:00+09:00' })
  readAt: string;

  @ApiProperty({ example: 1 })
  unreadCount: number;
}

export class NotificationReadAllResponse {
  @ApiProperty({ example: 2, description: '이번에 읽음 처리된 수' })
  updated: number;

  @ApiProperty({ example: 0 })
  unreadCount: number;
}

export class NotificationDeleteResponse {
  @ApiProperty({ example: 41 })
  id: number;

  @ApiProperty({ example: 1 })
  unreadCount: number;
}

export class NotificationPreferencesResponse {
  @ApiProperty({ example: true, description: '재능·예약 (신청·수락·확정·완료·취소)' })
  booking: boolean;

  @ApiProperty({ example: true, description: 'Time Coin (정산 적립·반환)' })
  coin: boolean;

  @ApiProperty({ example: true, description: '채팅 메시지' })
  chat: boolean;

  @ApiProperty({ example: true, description: '커뮤니티 (댓글·답글·좋아요·모임)' })
  community: boolean;

  @ApiProperty({ example: true, description: '챌린지 (시작·종료·인증 리마인더·목표 달성)' })
  challenge: boolean;

  @ApiProperty({ example: true, description: '예약 리마인더 (24시간 전 · 1시간 전)' })
  reminder: boolean;

  @ApiProperty({ example: true, description: '계정 보안 알림 — 끌 수 없음' })
  security: boolean;
}
