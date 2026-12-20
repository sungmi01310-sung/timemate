import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MeetingType, TalentCategory, TalentStatus } from '@prisma/client';

/** 재능 제공자 공개 정보 — 이메일 등 개인정보는 포함하지 않는다 */
export class TalentProviderResponse {
  @ApiProperty({ example: 3 })
  id: number;

  @ApiProperty({ example: '민지메이트' })
  nickname: string;

  @ApiPropertyOptional({ example: null, nullable: true })
  profileImageUrl: string | null;

  @ApiPropertyOptional({ example: '사진 찍는 걸 좋아하는 개발자예요.', nullable: true })
  introduction: string | null;
}

/** 재능 목록 카드 */
export class TalentSummaryResponse {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: '왕초보를 위한 프리미어 프로 영상 편집' })
  title: string;

  @ApiProperty({ enum: TalentCategory, example: TalentCategory.video })
  category: TalentCategory;

  @ApiProperty({ example: '브이로그 컷 편집부터 자막까지 2시간이면 충분해요' })
  summary: string;

  @ApiPropertyOptional({ example: 'http://localhost:4000/uploads/talents/3f2c….webp', nullable: true, description: '없으면 null (카테고리 기본 이미지 표시)' })
  imageUrl: string | null;

  @ApiProperty({ example: 120 })
  durationMinutes: number;

  @ApiProperty({ example: 2, description: '필요 Time Coin — 서버가 durationMinutes / 60 으로 계산' })
  requiredTimeCoin: number;

  @ApiProperty({ enum: MeetingType, example: MeetingType.ONLINE })
  meetingType: MeetingType;

  @ApiPropertyOptional({ example: null, nullable: true })
  location: string | null;

  @ApiProperty({ enum: TalentStatus, example: TalentStatus.ACTIVE })
  status: TalentStatus;

  @ApiProperty({ example: 4, description: '지금까지 받은 신청 수 (모든 상태)' })
  bookingCount: number;

  @ApiProperty({ type: TalentProviderResponse })
  provider: TalentProviderResponse;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  createdAt: string;

  @ApiProperty({ example: '2026-12-18T10:00:00+09:00' })
  updatedAt: string;
}

export class WeeklySlotResponse {
  @ApiProperty({ example: 1, description: '0=일 ~ 6=토' })
  dayOfWeek: number;

  @ApiProperty({ example: '19:00' })
  start: string;

  @ApiProperty({ example: '22:00' })
  end: string;
}

/** 재능 상세 */
export class TalentDetailResponse extends TalentSummaryResponse {
  @ApiProperty({ example: '편집 프로그램을 처음 켜보는 분도 따라올 수 있도록 …' })
  description: string;

  @ApiProperty({ type: [String] })
  offerings: string[];

  @ApiProperty({ type: [String] })
  targets: string[];

  @ApiProperty({ type: [String] })
  materials: string[];

  @ApiProperty({ type: [String] })
  process: string[];

  @ApiProperty({ type: [String] })
  notes: string[];

  @ApiProperty({ type: [WeeklySlotResponse], description: '주간 예약 가능 시간 (KST)' })
  availability: WeeklySlotResponse[];

  @ApiProperty({ type: [String], example: ['2026-12-25'], description: '예약 불가 날짜 (KST)' })
  blockedDates: string[];

  @ApiProperty({ example: false, description: '로그인한 회원이 이 재능의 제공자인지' })
  isOwner: boolean;
}

export class TalentPageResponse {
  @ApiProperty({ type: [TalentSummaryResponse] })
  items: TalentSummaryResponse[];

  @ApiProperty({ example: 12 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 9 })
  pageSize: number;

  @ApiProperty({ example: 2 })
  totalPages: number;
}

export class RegionListResponse {
  @ApiProperty({ type: [String], example: ['서울 마포구'] })
  regions: string[];
}

export class TimeSlotResponse {
  @ApiProperty({ example: '2026-12-22T19:00:00+09:00', description: 'POST /bookings 의 startAt 으로 그대로 사용' })
  startAt: string;

  @ApiProperty({ example: '2026-12-22T21:00:00+09:00' })
  endAt: string;

  @ApiProperty({ example: '19:00' })
  time: string;

  @ApiProperty({ example: true, description: 'false = 이미 다른 신청·예약과 겹침' })
  available: boolean;
}

export class AvailabilityDayResponse {
  @ApiProperty({ example: '2026-12-22' })
  date: string;

  @ApiProperty({ example: 2 })
  dayOfWeek: number;

  @ApiProperty({ example: false, description: '제공자가 지정한 예약 불가 날짜' })
  blocked: boolean;

  @ApiProperty({ type: [TimeSlotResponse] })
  slots: TimeSlotResponse[];
}

export class TalentAvailabilityResponse {
  @ApiProperty({ example: 1 })
  talentId: number;

  @ApiProperty({ example: 120 })
  durationMinutes: number;

  @ApiProperty({ example: 'Asia/Seoul' })
  timezone: string;

  @ApiProperty({ example: '2026-12-18' })
  from: string;

  @ApiProperty({ example: '2027-01-28' })
  to: string;

  @ApiProperty({ example: '2027-02-16', description: '예약 가능한 마지막 날짜' })
  bookableUntil: string;

  @ApiProperty({ type: [AvailabilityDayResponse] })
  days: AvailabilityDayResponse[];
}

/** 저장한 재능 — 저장 시각 포함 (STEP 10) */
export class SavedTalentResponse extends TalentSummaryResponse {
  @ApiProperty({ example: '2026-12-20T10:00:00+09:00' })
  savedAt: string;
}

export class SavedTalentPageResponse {
  @ApiProperty({ type: [SavedTalentResponse] })
  items: SavedTalentResponse[];

  @ApiProperty({ example: 3 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 10 })
  pageSize: number;

  @ApiProperty({ example: 1 })
  totalPages: number;
}

export class TalentBookmarkIdsResponse {
  @ApiProperty({ example: [3, 7], type: [Number] })
  ids: number[];
}

export class TalentBookmarkStateResponse {
  @ApiProperty({ example: 3 })
  talentId: number;

  @ApiProperty({ example: true })
  bookmarked: boolean;
}
