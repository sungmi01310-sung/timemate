import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ChatService } from '../../service/chat/chat.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { ChatMessageQuery, ChatReadDTO, ChatRoomListQuery } from '../../domain/dto/chat.dto.js';
import {
  ChatMessagePageResponse,
  ChatReadResponse,
  ChatRoomDetailResponse,
  ChatRoomSummaryResponse,
  ChatUnreadCountResponse,
} from '../../domain/response/chat.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 채팅 REST API — /api/chat/*
 * 초기 조회·페이지네이션·재연결 복구는 REST, 실시간 전송은 Socket.IO (docs/socket-events.md)
 *
 * 채팅방을 만드는 API 는 없다. 방은 예약 신청 트랜잭션에서 서버가 만든다 (예약 1건 = 방 1개).
 * 메시지 전송도 REST 로는 열지 않는다 — 소켓 한 경로로만 저장·전송해 중복 경로를 만들지 않는다.
 */
@ApiTags('Chat (거래 채팅)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@ApiErrorResponse(401, '로그인 필요', '로그인이 필요합니다.')
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @ApiOperation({ summary: '내 채팅방 목록', description: '최근 메시지순. filter=all|unread|active, q=상대 닉네임·재능 제목' })
  @ApiWrappedResponse(200, '목록', ChatRoomSummaryResponse)
  @Get('rooms')
  async rooms(@CurrentMember() member: AuthMember, @Query() query: ChatRoomListQuery) {
    return new ApiResponse(true, '채팅방 목록입니다.', await this.chatService.listRooms(member.id, query));
  }

  @ApiOperation({ summary: '안 읽은 메시지 총합', description: '헤더 배지용' })
  @ApiWrappedResponse(200, '안 읽은 수', ChatUnreadCountResponse)
  @Get('unread-count')
  async unreadCount(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '안 읽은 메시지 수입니다.', { unreadTotal: await this.chatService.unreadTotal(member.id) });
  }

  @ApiOperation({ summary: '예약의 채팅방', description: '거래 상세·신청 카드의 "채팅하기" 버튼용. 당사자가 아니면 404' })
  @ApiWrappedResponse(200, '채팅방', ChatRoomDetailResponse)
  @ApiErrorResponse(404, '없음', '채팅방을 찾을 수 없어요.')
  @Get('rooms/by-booking/:bookingId')
  async byBooking(@CurrentMember() member: AuthMember, @Param('bookingId', ParseIntPipe) bookingId: number) {
    return new ApiResponse(true, '채팅방입니다.', await this.chatService.roomByBooking(bookingId, member.id));
  }

  @ApiOperation({ summary: '채팅방 상세', description: '참여자만. 상대가 읽은 위치 포함' })
  @ApiWrappedResponse(200, '채팅방', ChatRoomDetailResponse)
  @ApiErrorResponse(404, '없음', '채팅방을 찾을 수 없어요.')
  @Get('rooms/:roomId')
  async room(@CurrentMember() member: AuthMember, @Param('roomId', ParseIntPipe) roomId: number) {
    return new ApiResponse(true, '채팅방입니다.', await this.chatService.roomDetail(roomId, member.id));
  }

  @ApiOperation({
    summary: '메시지 조회 (커서)',
    description: 'before=id → 그보다 오래된 메시지, after=id → 그보다 새 메시지(재연결 복구), 없으면 최신. 결과는 id 오름차순',
  })
  @ApiWrappedResponse(200, '메시지', ChatMessagePageResponse)
  @ApiErrorResponse(404, '없음', '채팅방을 찾을 수 없어요.')
  @Get('rooms/:roomId/messages')
  async messages(@CurrentMember() member: AuthMember, @Param('roomId', ParseIntPipe) roomId: number, @Query() query: ChatMessageQuery) {
    return new ApiResponse(true, '메시지 목록입니다.', await this.chatService.messages(roomId, member.id, query));
  }

  @ApiOperation({ summary: '읽음 처리', description: '마지막으로 읽은 메시지 id 를 앞으로만 이동 (뒤로 가는 요청은 무시)' })
  @ApiWrappedResponse(200, '읽음', ChatReadResponse)
  @ApiErrorResponse(400, '다른 방의 메시지')
  @ApiErrorResponse(404, '없음', '채팅방을 찾을 수 없어요.')
  @HttpCode(200)
  @Post('rooms/:roomId/read')
  async read(@CurrentMember() member: AuthMember, @Param('roomId', ParseIntPipe) roomId: number, @Body() dto: ChatReadDTO) {
    return new ApiResponse(true, '읽음 처리했어요.', await this.chatService.read(member.id, roomId, dto.lastReadMessageId));
  }
}
