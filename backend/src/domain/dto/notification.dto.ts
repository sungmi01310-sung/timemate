import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { NotificationCategory } from '@prisma/client';
import { NOTIFICATION_PAGE_SIZE, NOTIFICATION_PAGE_SIZE_MAX } from '../../config/notification.constants.js';

export const NOTIFICATION_FILTERS = ['ALL', 'UNREAD', ...Object.values(NotificationCategory)] as const;
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number];

/** GET /notifications — 내 알림 목록 */
export class NotificationListQuery {
  @ApiPropertyOptional({
    enum: NOTIFICATION_FILTERS,
    default: 'ALL',
    description: 'ALL 전체 / UNREAD 읽지 않음 / BOOKING 재능·예약 / COIN Time Coin / CHAT 채팅 / COMMUNITY 커뮤니티 / CHALLENGE 챌린지 / SYSTEM 시스템',
  })
  @IsOptional()
  @IsIn(NOTIFICATION_FILTERS)
  filter?: NotificationFilter;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @ApiPropertyOptional({ example: NOTIFICATION_PAGE_SIZE, default: NOTIFICATION_PAGE_SIZE })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(NOTIFICATION_PAGE_SIZE_MAX)
  pageSize?: number;
}

/** PATCH /members/me/notification-preferences — 보낸 항목만 바뀐다. 계정 보안 알림은 끌 수 없어 항목이 없다 */
export class UpdateNotificationPreferencesDTO {
  @ApiPropertyOptional({ example: true, description: '재능·예약' })
  @IsOptional()
  @IsBoolean()
  booking?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Time Coin (정산·반환)' })
  @IsOptional()
  @IsBoolean()
  coin?: boolean;

  @ApiPropertyOptional({ example: true, description: '채팅' })
  @IsOptional()
  @IsBoolean()
  chat?: boolean;

  @ApiPropertyOptional({ example: true, description: '커뮤니티' })
  @IsOptional()
  @IsBoolean()
  community?: boolean;

  @ApiPropertyOptional({ example: true, description: '챌린지' })
  @IsOptional()
  @IsBoolean()
  challenge?: boolean;

  @ApiPropertyOptional({ example: true, description: '예약 리마인더' })
  @IsOptional()
  @IsBoolean()
  reminder?: boolean;
}
