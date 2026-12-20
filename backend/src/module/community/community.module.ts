import { Module } from '@nestjs/common';
import { TalentModule } from '../talent/talent.module.js';
import { PostController } from '../../controller/community/post.controller.js';
import { PostRepository } from '../../repository/community/post.repository.js';
import { PostService } from '../../service/community/post.service.js';
import { CommunityImageStorage } from '../../service/community/community-image.storage.js';
import { CommunityCacheService } from '../../service/community/community-cache.service.js';
import { CommentController } from '../../controller/community/comment.controller.js';
import { ReactionController } from '../../controller/community/reaction.controller.js';
import { CommentRepository } from '../../repository/community/comment.repository.js';
import { ReactionRepository } from '../../repository/community/reaction.repository.js';
import { CommentService } from '../../service/community/comment.service.js';
import { ReactionService } from '../../service/community/reaction.service.js';
import { GroupController } from '../../controller/community/group.controller.js';
import { GroupRepository } from '../../repository/community/group.repository.js';
import { GroupService } from '../../service/community/group.service.js';
import { ChallengeController } from '../../controller/community/challenge.controller.js';
import { ChallengeRepository } from '../../repository/community/challenge.repository.js';
import { ChallengeService } from '../../service/community/challenge.service.js';
import { CommunityEvents } from '../../service/community/community.events.js';
import { CommunityGateway } from '../../gateway/community/community.gateway.js';
import { ReportController } from '../../controller/community/report.controller.js';
import { ReportRepository } from '../../repository/community/report.repository.js';
import { ReportService } from '../../service/community/report.service.js';

/**
 * 커뮤니티 모듈 (STEP 9) — 게시글 · 댓글 · 좋아요 · 북마크 · 검색 · 모임 · 챌린지 · 신고
 * 이미지 저장은 TalentModule 의 TalentImageStorage(저장 위치·URL 규칙)를 재사용한다.
 * Time Coin(WalletModule)·거래(TradeService) 로직은 가져오지 않는다.
 * 실시간: CommunityGateway 는 채팅과 같은 Socket.IO 서버·인증을 쓰고, CommunityEvents(저장 성공 후 발행)를 방에 전달만 한다.
 */
@Module({
  imports: [TalentModule],
  controllers: [PostController, CommentController, ReactionController, GroupController, ChallengeController, ReportController],
  providers: [
    PostRepository,
    CommentRepository,
    ReactionRepository,
    GroupRepository,
    ChallengeRepository,
    PostService,
    CommentService,
    ReactionService,
    GroupService,
    ChallengeService,
    CommunityImageStorage,
    CommunityCacheService,
    CommunityEvents,
    CommunityGateway,
    ReportRepository,
    ReportService,
  ],
  exports: [CommunityEvents], // STEP 11 — 알림 모듈이 구독
})
export class CommunityModule {}
