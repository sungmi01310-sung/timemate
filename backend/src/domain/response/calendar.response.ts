import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CALENDAR_SOURCE, type CalendarColorType, type CalendarSourceType } from '../../config/calendar.constants.js';

/**
 * 통합 캘린더 일정 — 예약·모임·챌린지는 원래 테이블에서 읽어 이 모양으로 바꿔 보낼 뿐, 따로 저장하지 않는다.
 */
export class CalendarEventResponse {
  @ApiProperty({ example: 'BOOKING-12', description: '화면용 고유 키 (sourceType-sourceId)' })
  id: string;

  @ApiProperty({ example: 12, description: '원본 데이터 ID' })
  sourceId: number;

  @ApiProperty({ enum: CALENDAR_SOURCE })
  sourceType: CalendarSourceType;

  @ApiProperty({ example: '프리미어 영상 편집 기초' })
  title: string;

  @ApiPropertyOptional({ example: '배움메이트님과 · 온라인', nullable: true })
  description: string | null;

  @ApiProperty({ example: '2026-12-24T19:00:00+09:00', description: 'KST. 종일 일정은 시작일 00:00' })
  startAt: string;

  @ApiProperty({ example: '2026-12-24T21:00:00+09:00', description: 'KST. 종일 일정은 마지막 날 다음 날 00:00 (미포함)' })
  endAt: string;

  @ApiProperty({ example: false })
  allDay: boolean;

  @ApiProperty({ example: 'CONFIRMED', description: '예약 상태 / 모임 상태 / 챌린지 UPCOMING·ONGOING·ENDED / 개인 SCHEDULED' })
  status: string;

  @ApiProperty({ enum: ['TALENT', 'STUDY', 'CHALLENGE', 'PERSONAL'] })
  colorType: CalendarColorType;

  @ApiPropertyOptional({ example: '/my/trades/12', nullable: true })
  detailUrl: string | null;

  @ApiProperty({ example: false, description: '개인 일정만 true — 예약·모임·챌린지는 캘린더에서 수정·삭제할 수 없다' })
  editable: boolean;

  @ApiPropertyOptional({ example: false, description: '예약 ACCEPTED = 거래 확정 대기' })
  tentative?: boolean;

  @ApiPropertyOptional({ enum: ['PROVIDER', 'REQUESTER'], description: '예약에서 나의 역할' })
  role?: 'PROVIDER' | 'REQUESTER';

  @ApiPropertyOptional({ example: '배움메이트', description: '예약 상대 닉네임' })
  counterpartNickname?: string;

  @ApiPropertyOptional({ example: ['2026-12-20'], type: [String], description: '챌린지 — 조회 범위 안에서 인증한 날짜 (KST)' })
  checkInDates?: string[];
}

export class CalendarRangeResponse {
  @ApiProperty({ example: '2026-12-01' })
  startAt: string;

  @ApiProperty({ example: '2026-12-31' })
  endAt: string;

  @ApiProperty({ type: [CalendarEventResponse] })
  events: CalendarEventResponse[];
}

export class PersonalEventSaveResponse {
  @ApiProperty({ type: CalendarEventResponse })
  event: CalendarEventResponse;

  @ApiProperty({ type: [CalendarEventResponse], description: '시간이 겹치는 다른 일정 (안내용 — 저장은 막지 않는다)' })
  overlaps: CalendarEventResponse[];
}
