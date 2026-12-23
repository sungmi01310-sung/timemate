-- STEP 13 소셜 로그인 — 추가만 하는 변경 (기존 데이터 삭제·변경 없음, linkedAt 채우기 제외)
--  1) AuthProvider enum 에 KAKAO·NAVER·GOOGLE 추가
--  2) AuthAccount.linkedAt 추가 (기존 행은 회원 가입 시각으로 채움)
--  3) Member.memberEmail NULL 허용 (이메일 미제공 소셜 가입자)
--  4) (memberProvider, memberProviderId) UNIQUE — 같은 소셜 계정의 중복 연결 방지 (LOCAL 은 NULL 이라 영향 없음)

-- AlterTable
ALTER TABLE `tbl_auth_account` ADD COLUMN `linkedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    MODIFY `memberProvider` ENUM('LOCAL', 'KAKAO', 'NAVER', 'GOOGLE') NOT NULL;

-- AlterTable
ALTER TABLE `tbl_member` MODIFY `memberEmail` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `tbl_auth_account_memberProvider_memberProviderId_key` ON `tbl_auth_account`(`memberProvider`, `memberProviderId`);


-- 기존 로그인 수단의 연결 시각 = 회원 가입 시각
UPDATE `tbl_auth_account` a JOIN `tbl_member` m ON m.`id` = a.`memberId` SET a.`linkedAt` = m.`memberCreatedAt`;
