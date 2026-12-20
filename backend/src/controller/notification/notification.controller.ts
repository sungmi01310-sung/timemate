import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationService } from '../../service/notification/notification.service.js';
import { JwtAuthGuard } from '../../module/auth/guard/jwt-auth.guard.js';
import { CurrentMember } from '../../decorator/current-member.decorator.js';
import { ApiResponse } from '../../common/dto/api-response.dto.js';
import { ApiErrorResponse, ApiWrappedResponse } from '../../common/swagger/api-wrapped-response.js';
import { NotificationListQuery, UpdateNotificationPreferencesDTO } from '../../domain/dto/notification.dto.js';
import {
  NotificationDeleteResponse,
  NotificationPageResponse,
  NotificationPreferencesResponse,
  NotificationReadAllResponse,
  NotificationReadResponse,
  NotificationUnreadCountResponse,
} from '../../domain/response/notification.response.js';
import type { AuthMember } from '../../type/auth.type.js';

/**
 * 알림 API — /api/notifications/* (STEP 11)
 * 모두 로그인 필요. 회원은 토큰에서만 정하고, 다른 회원의 알림 id 는 존재 여부도 알려주지 않는다(404).
 * 알림을 만드는 공개 API 는 없다 — 알림은 거래·채팅·커뮤니티 서비스가 저장에 성공한 뒤 서버에서만 만든다.
 */
@ApiTags('Notifications (알림)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@ApiErrorResponse(401, '로그인 필요')
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @ApiOperation({ summary: '내 알림 목록', description: '최신순. filter 로 읽지 않음·분류별 조회. 삭제한 알림은 보이지 않습니다.' })
  @ApiWrappedResponse(200, '목록', NotificationPageResponse)
  @Get()
  async list(@CurrentMember() member: AuthMember, @Query() query: NotificationListQuery) {
    return new ApiResponse(true, '알림 목록입니다.', await this.notificationService.list(member.id, query));
  }

  @ApiOperation({ summary: '읽지 않은 알림 수', description: '헤더 배지용. 소켓 재연결 시 이 값으로 다시 맞춥니다.' })
  @ApiWrappedResponse(200, '읽지 않은 수', NotificationUnreadCountResponse)
  @Get('unread-count')
  async unreadCount(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '읽지 않은 알림 수입니다.', { unreadCount: await this.notificationService.unreadCount(member.id) });
  }

  @ApiOperation({ summary: '모두 읽음' })
  @ApiWrappedResponse(200, '읽음 처리', NotificationReadAllResponse)
  @Patch('read-all')
  async readAll(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '모든 알림을 읽음 처리했어요.', await this.notificationService.markAllRead(member.id));
  }

  @ApiOperation({ summary: '알림 읽음', description: '이미 읽은 알림이면 그대로 성공합니다.' })
  @ApiWrappedResponse(200, '읽음 처리', NotificationReadResponse)
  @ApiErrorResponse(404, '알림을 찾을 수 없어요.')
  @Patch(':id/read')
  async read(@CurrentMember() member: AuthMember, @Param('id', ParseIntPipe) id: number) {
    return new ApiResponse(true, '알림을 읽음 처리했어요.', await this.notificationService.markRead(member.id, id));
  }

  @ApiOperation({ summary: '알림 삭제', description: '목록에서 숨깁니다. 같은 사건의 알림은 다시 만들어지지 않습니다.' })
  @ApiWrappedResponse(200, '삭제', NotificationDeleteResponse)
  @ApiErrorResponse(404, '알림을 찾을 수 없어요.')
  @Delete(':id')
  async remove(@CurrentMember() member: AuthMember, @Param('id', ParseIntPipe) id: number) {
    return new ApiResponse(true, '알림을 삭제했어요.', await this.notificationService.remove(member.id, id));
  }
}

/** 알림 수신 설정 — /api/members/me/notification-preferences (STEP 10 MemberPreference 의 JSON 을 확장해 사용) */
@ApiTags('Notifications (알림)')
@ApiCookieAuth('accessToken')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@ApiErrorResponse(401, '로그인 필요')
@Controller('members/me/notification-preferences')
export class NotificationPreferenceController {
  constructor(private readonly notificationService: NotificationService) {}

  @ApiOperation({ summary: '알림 수신 설정 조회', description: '저장된 값이 없으면 모두 켜짐. 계정 보안 알림(security)은 항상 켜짐입니다.' })
  @ApiWrappedResponse(200, '설정', NotificationPreferencesResponse)
  @Get()
  async get(@CurrentMember() member: AuthMember) {
    return new ApiResponse(true, '알림 수신 설정입니다.', await this.notificationService.preferences(member.id));
  }

  @ApiOperation({ summary: '알림 수신 설정 변경', description: '보낸 항목만 바뀝니다. 꺼진 분류의 알림은 이후 만들어지지 않습니다.' })
  @ApiWrappedResponse(200, '변경된 설정', NotificationPreferencesResponse)
  @ApiErrorResponse(400, '입력값 오류')
  @Patch()
  async update(@CurrentMember() member: AuthMember, @Body() dto: UpdateNotificationPreferencesDTO) {
    return new ApiResponse(true, '알림 수신 설정을 저장했어요.', await this.notificationService.updatePreferences(member.id, dto));
  }
}
