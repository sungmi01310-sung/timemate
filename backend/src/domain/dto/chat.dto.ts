import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, Max } from 'class-validator';
import { CHAT_PAGE_MAX } from '../../config/chat.constants.js';

export const CHAT_ROOM_FILTERS = ['all', 'unread', 'active'] as const;
export type ChatRoomFilter = (typeof CHAT_ROOM_FILTERS)[number];

/** GET /chat/rooms */
export class ChatRoomListQuery {
  @ApiPropertyOptional({ enum: CHAT_ROOM_FILTERS, default: 'all', description: 'all 전체 / unread 안 읽음 / active 진행 중 거래' })
  @IsOptional()
  @IsIn(CHAT_ROOM_FILTERS)
  filter?: ChatRoomFilter;

  @ApiPropertyOptional({ example: '영상', description: '상대 닉네임·재능 제목 검색' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  q?: string;
}

/** GET /chat/rooms/:roomId/messages — before·after 중 하나만. 둘 다 없으면 최신 메시지 */
export class ChatMessageQuery {
  @ApiPropertyOptional({ example: 120, description: '이 id 보다 오래된 메시지 (위로 스크롤)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  before?: number;

  @ApiPropertyOptional({ example: 100, description: '이 id 보다 새로운 메시지 (재연결 후 누락 복구)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  after?: number;

  @ApiPropertyOptional({ example: 30, default: 30, description: `최대 ${CHAT_PAGE_MAX}` })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(CHAT_PAGE_MAX)
  limit?: number;
}

/** POST /chat/rooms/:roomId/read */
export class ChatReadDTO {
  @ApiProperty({ example: 105, description: '화면에서 실제로 본 마지막 메시지 id' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lastReadMessageId: number;
}
