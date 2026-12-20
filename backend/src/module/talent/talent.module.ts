import { Module } from '@nestjs/common';
import { TalentController } from '../../controller/talent/talent.controller.js';
import { TalentRepository } from '../../repository/talent/talent.repository.js';
import { TalentService } from '../../service/talent/talent.service.js';
import { TalentImageStorage } from '../../service/talent/talent-image.storage.js';
import { TalentBookmarkService } from '../../service/talent/talent-bookmark.service.js';

/**
 * 재능 모듈 — 재능 등록·검색·상세·일정·이미지
 * BookingModule(예약 검증)과 MemberModule(/members/me/talents)이 사용하므로 export 한다.
 */
@Module({
  controllers: [TalentController],
  providers: [TalentRepository, TalentService, TalentImageStorage, TalentBookmarkService],
  exports: [TalentRepository, TalentService, TalentImageStorage],
})
export class TalentModule {}
