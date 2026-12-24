import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus, ChatMessageType, MeetingType } from '@prisma/client';

export class ChatMemberBriefResponse {
  @ApiProperty({ example: 12 })
  id: number;

  @ApiProperty({ example: '민지메이트' })
  nickname: string;

  @ApiPropertyOptional({ example: null, nullable: true })
  profileImageUrl: string | null;
}

/** 채팅 화면에 필요한 예약 요약 — 상태는 Booking 원본에서 매번 읽는다 (채팅에 복사 저장하지 않음) */
export class ChatBookingBriefResponse {
  @ApiProperty({ example: 31 })
  id: number;

  @ApiProperty({ enum: BookingStatus })
  status: BookingStatus;

  @ApiProperty({ example: '영상 편집 기초' })
  talentTitle: string;

  @ApiProperty({ example: '2026-12-22T19:00:00+09:00' })
  startAt: string;

  @ApiProperty({ example: '2026-12-22T21:00:00+09:00' })
  endAt: string;

  @ApiProperty({ example: 2 })
  requiredTimeCoin: number;

  @ApiProperty({ enum: MeetingType })
  meetingType: MeetingType;
}

/** STEP 16 — 채팅 이미지 첨부 (비공개: url 은 GET /uploads/{id} 로 받는 5분 서명 URL) */
export class ChatAttachmentResponse {
  @ApiProperty({ example: '3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f', description: '파일 ID — GET /api/uploads/{id} 로 조회 URL 을 받는다' })
  id: string;

  @ApiPropertyOptional({ example: 1280, nullable: true })
  width: number | null;

  @ApiPropertyOptional({ example: 960, nullable: true })
  height: number | null;
}

export class ChatMessageResponse {
  @ApiProperty({ example: 105, description: '자동 증가 id — 정렬·커서·읽음 기준' })
  id: number;

  @ApiProperty({ example: 4 })
  roomId: number;

  @ApiProperty({ enum: ChatMessageType })
  type: ChatMessageType;

  @ApiPropertyOptional({ example: 12, nullable: true, description: 'SYSTEM 이면 null' })
  senderId: number | null;

  @ApiProperty({ example: '안녕하세요! 일정 확인 부탁드려요.', description: '일반 텍스트 (HTML 로 해석하지 않는다)' })
  content: string;

  @ApiPropertyOptional({ nullable: true, description: '내가 보낸 메시지에만 포함 (전송 상태 매칭용)' })
  clientMessageId: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'SYSTEM 메시지의 { bookingId, from, to, reason, actorId }' })
  systemPayload: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: ChatAttachmentResponse, nullable: true, description: 'IMAGE 메시지의 첨부 (STEP 16)' })
  attachment: ChatAttachmentResponse | null;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;
}

export class ChatRoomSummaryResponse {
  @ApiProperty({ example: 4 })
  id: number;

  @ApiProperty({ example: 31 })
  bookingId: number;

  @ApiProperty({ enum: ['REQUESTER', 'PROVIDER'] })
  myRole: 'REQUESTER' | 'PROVIDER';

  @ApiProperty({ type: ChatMemberBriefResponse })
  counterpart: ChatMemberBriefResponse;

  @ApiProperty({ type: ChatBookingBriefResponse })
  booking: ChatBookingBriefResponse;

  @ApiPropertyOptional({ type: ChatMessageResponse, nullable: true })
  lastMessage: ChatMessageResponse | null;

  @ApiProperty({ example: 2, description: '내가 마지막으로 읽은 메시지 이후, 내가 보내지 않은 메시지 수' })
  unreadCount: number;

  @ApiPropertyOptional({ example: 101, nullable: true })
  lastReadMessageId: number | null;

  @ApiProperty({ example: true, description: '상대가 지금 접속 중인지 (탭이 하나라도 연결돼 있으면 true)' })
  counterpartOnline: boolean;

  @ApiProperty({ example: false, description: '거절·취소된 거래는 읽기 전용' })
  readOnly: boolean;
}

export class ChatRoomDetailResponse extends ChatRoomSummaryResponse {
  @ApiPropertyOptional({ example: 104, nullable: true, description: '상대가 마지막으로 읽은 메시지 (읽음 표시)' })
  counterpartLastReadMessageId: number | null;

  @ApiPropertyOptional({ example: '2026-12-24T10:20:00+09:00', nullable: true, description: '상대가 오프라인이면 마지막 접속 종료 시각 (모르면 null) — STEP 14' })
  counterpartLastSeenAt: string | null;
}

export class ChatMessagePageResponse {
  @ApiProperty({ type: [ChatMessageResponse], description: '오래된 순(id 오름차순)' })
  items: ChatMessageResponse[];

  @ApiProperty({ description: '이전(더 오래된) 메시지가 더 있는지' })
  hasMoreBefore: boolean;

  @ApiProperty({ description: '이후(더 새로운) 메시지가 더 있는지 — after 로 조회할 때' })
  hasMoreAfter: boolean;
}

export class ChatUnreadCountResponse {
  @ApiProperty({ example: 3 })
  unreadTotal: number;
}

export class ChatReadResponse {
  @ApiProperty({ example: 4 })
  roomId: number;

  @ApiPropertyOptional({ example: 105, nullable: true })
  lastReadMessageId: number | null;

  @ApiProperty({ description: '읽음 위치가 앞으로 이동했는지 (뒤로는 이동하지 않음)' })
  changed: boolean;

  @ApiProperty({ example: 0 })
  unreadCount: number;

  @ApiProperty({ example: 1 })
  unreadTotal: number;
}
