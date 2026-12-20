-- AlterTable
ALTER TABLE `tbl_coin_ledger` MODIFY `type` ENUM('INITIAL_GRANT', 'LOCK', 'REFUND', 'SETTLE_SPEND', 'SETTLE_EARN', 'WITHDRAWAL_FORFEIT') NOT NULL;

-- AlterTable
ALTER TABLE `tbl_member` ADD COLUMN `meetingPreference` ENUM('ONLINE', 'OFFLINE', 'BOTH') NULL,
    ADD COLUMN `region` VARCHAR(50) NULL;

-- AlterTable
ALTER TABLE `tbl_member_category` MODIFY `kind` ENUM('INTEREST', 'OFFER', 'LEARN') NOT NULL;

-- CreateTable
CREATE TABLE `tbl_member_preference` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberId` INTEGER NOT NULL,
    `profileVisibility` ENUM('PUBLIC', 'MEMBERS', 'PRIVATE') NOT NULL DEFAULT 'PUBLIC',
    `notificationPreferences` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tbl_member_preference_memberId_key`(`memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_personal_schedule` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberId` INTEGER NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `description` VARCHAR(1000) NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `allDay` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `tbl_personal_schedule_memberId_startAt_idx`(`memberId`, `startAt`),
    INDEX `tbl_personal_schedule_memberId_endAt_idx`(`memberId`, `endAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_talent_bookmark` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberId` INTEGER NOT NULL,
    `talentId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_talent_bookmark_memberId_createdAt_idx`(`memberId`, `createdAt`),
    INDEX `tbl_talent_bookmark_talentId_idx`(`talentId`),
    UNIQUE INDEX `tbl_talent_bookmark_memberId_talentId_key`(`memberId`, `talentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tbl_member_preference` ADD CONSTRAINT `tbl_member_preference_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_personal_schedule` ADD CONSTRAINT `tbl_personal_schedule_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_talent_bookmark` ADD CONSTRAINT `tbl_talent_bookmark_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_talent_bookmark` ADD CONSTRAINT `tbl_talent_bookmark_talentId_fkey` FOREIGN KEY (`talentId`) REFERENCES `tbl_talent`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
