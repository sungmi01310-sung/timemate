import { Module } from '@nestjs/common';
import { MemberController } from '../../controller/member/member.controller.js';
import { MemberRepository } from '../../repository/member/member.repository.js';
import { MemberService } from '../../service/member/member.service.js';
import { ProfileImageStorage } from '../../service/member/profile-image.storage.js';
import { TalentModule } from '../talent/talent.module.js';
import { WalletModule } from '../wallet/wallet.module.js';

/**
 * 회원 모듈 — 회원 데이터(Repository)와 회원 관리(Service), /members API
 * AuthModule 이 MemberService/MemberRepository 를 사용하므로 export 한다.
 * (학원 코드의 forwardRef 순환 참조는 비밀번호 해시를 AuthService 로 모아서 제거)
 */
@Module({
  imports: [TalentModule, WalletModule],
  controllers: [MemberController],
  providers: [MemberRepository, MemberService, ProfileImageStorage],
  exports: [MemberRepository, MemberService, ProfileImageStorage],
})
export class MemberModule {}
