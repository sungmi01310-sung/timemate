-- CreateTable
CREATE TABLE `tbl_post` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `authorId` INTEGER NOT NULL,
    `category` ENUM('FREE', 'TALENT', 'QUESTION', 'REVIEW') NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `content` TEXT NOT NULL,
    `viewCount` INTEGER NOT NULL DEFAULT 0,
    `likeCount` INTEGER NOT NULL DEFAULT 0,
    `commentCount` INTEGER NOT NULL DEFAULT 0,
    `bookingId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    INDEX `tbl_post_category_deletedAt_createdAt_idx`(`category`, `deletedAt`, `createdAt`),
    INDEX `tbl_post_deletedAt_createdAt_idx`(`deletedAt`, `createdAt`),
    INDEX `tbl_post_authorId_createdAt_idx`(`authorId`, `createdAt`),
    UNIQUE INDEX `tbl_post_bookingId_authorId_key`(`bookingId`, `authorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_post_image` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uploaderId` INTEGER NOT NULL,
    `postId` INTEGER NULL,
    `path` VARCHAR(255) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_post_image_postId_sortOrder_idx`(`postId`, `sortOrder`),
    INDEX `tbl_post_image_uploaderId_postId_idx`(`uploaderId`, `postId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_tag` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(20) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `tbl_tag_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_post_tag` (
    `postId` INTEGER NOT NULL,
    `tagId` INTEGER NOT NULL,

    INDEX `tbl_post_tag_tagId_idx`(`tagId`),
    PRIMARY KEY (`postId`, `tagId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_comment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `postId` INTEGER NOT NULL,
    `authorId` INTEGER NOT NULL,
    `parentId` INTEGER NULL,
    `content` VARCHAR(1000) NOT NULL,
    `likeCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `editedAt` DATETIME(3) NULL,
    `deletedAt` DATETIME(3) NULL,

    INDEX `tbl_comment_postId_parentId_id_idx`(`postId`, `parentId`, `id`),
    INDEX `tbl_comment_authorId_createdAt_idx`(`authorId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_post_like` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `postId` INTEGER NOT NULL,
    `memberId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_post_like_memberId_idx`(`memberId`),
    UNIQUE INDEX `tbl_post_like_postId_memberId_key`(`postId`, `memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_comment_like` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `commentId` INTEGER NOT NULL,
    `memberId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_comment_like_memberId_idx`(`memberId`),
    UNIQUE INDEX `tbl_comment_like_commentId_memberId_key`(`commentId`, `memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_bookmark` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `postId` INTEGER NOT NULL,
    `memberId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_bookmark_memberId_createdAt_idx`(`memberId`, `createdAt`),
    UNIQUE INDEX `tbl_bookmark_postId_memberId_key`(`postId`, `memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_community_report` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `reporterId` INTEGER NOT NULL,
    `targetType` ENUM('POST', 'COMMENT') NOT NULL,
    `targetId` INTEGER NOT NULL,
    `reason` ENUM('SPAM', 'INAPPROPRIATE', 'ABUSE', 'PRIVACY', 'FALSE_INFO', 'OTHER') NOT NULL,
    `description` VARCHAR(500) NULL,
    `status` ENUM('OPEN', 'RESOLVED', 'DISMISSED') NOT NULL DEFAULT 'OPEN',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_community_report_targetType_targetId_idx`(`targetType`, `targetId`),
    UNIQUE INDEX `tbl_community_report_reporterId_targetType_targetId_key`(`reporterId`, `targetType`, `targetId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_study_group` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ownerId` INTEGER NOT NULL,
    `title` VARCHAR(60) NOT NULL,
    `category` ENUM('dev', 'design', 'video', 'music', 'language', 'hobby', 'sports', 'etc') NOT NULL,
    `imageUrl` VARCHAR(255) NULL,
    `summary` VARCHAR(120) NOT NULL,
    `description` TEXT NOT NULL,
    `goal` VARCHAR(500) NOT NULL,
    `target` VARCHAR(300) NULL,
    `maxMembers` INTEGER NOT NULL,
    `meetingType` ENUM('ONLINE', 'OFFLINE', 'BOTH') NOT NULL,
    `location` VARCHAR(50) NULL,
    `startDate` DATE NOT NULL,
    `endDate` DATE NOT NULL,
    `schedule` VARCHAR(200) NOT NULL,
    `recruitUntil` DATE NOT NULL,
    `joinPolicy` ENUM('INSTANT', 'APPROVAL') NOT NULL,
    `status` ENUM('RECRUITING', 'CLOSED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'RECRUITING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `tbl_study_group_status_recruitUntil_idx`(`status`, `recruitUntil`),
    INDEX `tbl_study_group_category_status_idx`(`category`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_study_group_member` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `groupId` INTEGER NOT NULL,
    `memberId` INTEGER NOT NULL,
    `role` ENUM('OWNER', 'MEMBER') NOT NULL DEFAULT 'MEMBER',
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN') NOT NULL,
    `message` VARCHAR(300) NULL,
    `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `approvedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `tbl_study_group_member_memberId_status_idx`(`memberId`, `status`),
    UNIQUE INDEX `tbl_study_group_member_groupId_memberId_key`(`groupId`, `memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_challenge` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `creatorId` INTEGER NOT NULL,
    `title` VARCHAR(60) NOT NULL,
    `category` ENUM('dev', 'design', 'video', 'music', 'language', 'hobby', 'sports', 'etc') NOT NULL,
    `imageUrl` VARCHAR(255) NULL,
    `description` TEXT NOT NULL,
    `goal` VARCHAR(200) NOT NULL,
    `certMethod` VARCHAR(300) NOT NULL,
    `startDate` DATE NOT NULL,
    `endDate` DATE NOT NULL,
    `targetCount` INTEGER NOT NULL,
    `isSample` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_challenge_startDate_endDate_idx`(`startDate`, `endDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_challenge_participant` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `challengeId` INTEGER NOT NULL,
    `memberId` INTEGER NOT NULL,
    `status` ENUM('ACTIVE', 'WITHDRAWN') NOT NULL DEFAULT 'ACTIVE',
    `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `tbl_challenge_participant_memberId_status_idx`(`memberId`, `status`),
    UNIQUE INDEX `tbl_challenge_participant_challengeId_memberId_key`(`challengeId`, `memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_challenge_check_in` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `participantId` INTEGER NOT NULL,
    `checkInDate` DATE NOT NULL,
    `content` VARCHAR(500) NOT NULL,
    `imageUrl` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_challenge_check_in_checkInDate_idx`(`checkInDate`),
    UNIQUE INDEX `tbl_challenge_check_in_participantId_checkInDate_key`(`participantId`, `checkInDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tbl_post` ADD CONSTRAINT `tbl_post_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_post` ADD CONSTRAINT `tbl_post_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `tbl_booking`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_post_image` ADD CONSTRAINT `tbl_post_image_uploaderId_fkey` FOREIGN KEY (`uploaderId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_post_image` ADD CONSTRAINT `tbl_post_image_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `tbl_post`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_post_tag` ADD CONSTRAINT `tbl_post_tag_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `tbl_post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_post_tag` ADD CONSTRAINT `tbl_post_tag_tagId_fkey` FOREIGN KEY (`tagId`) REFERENCES `tbl_tag`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_comment` ADD CONSTRAINT `tbl_comment_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `tbl_post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_comment` ADD CONSTRAINT `tbl_comment_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_comment` ADD CONSTRAINT `tbl_comment_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `tbl_comment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_post_like` ADD CONSTRAINT `tbl_post_like_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `tbl_post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_post_like` ADD CONSTRAINT `tbl_post_like_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_comment_like` ADD CONSTRAINT `tbl_comment_like_commentId_fkey` FOREIGN KEY (`commentId`) REFERENCES `tbl_comment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_comment_like` ADD CONSTRAINT `tbl_comment_like_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_bookmark` ADD CONSTRAINT `tbl_bookmark_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `tbl_post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_bookmark` ADD CONSTRAINT `tbl_bookmark_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_community_report` ADD CONSTRAINT `tbl_community_report_reporterId_fkey` FOREIGN KEY (`reporterId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_study_group` ADD CONSTRAINT `tbl_study_group_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_study_group_member` ADD CONSTRAINT `tbl_study_group_member_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `tbl_study_group`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_study_group_member` ADD CONSTRAINT `tbl_study_group_member_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_challenge` ADD CONSTRAINT `tbl_challenge_creatorId_fkey` FOREIGN KEY (`creatorId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_challenge_participant` ADD CONSTRAINT `tbl_challenge_participant_challengeId_fkey` FOREIGN KEY (`challengeId`) REFERENCES `tbl_challenge`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_challenge_participant` ADD CONSTRAINT `tbl_challenge_participant_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_challenge_check_in` ADD CONSTRAINT `tbl_challenge_check_in_participantId_fkey` FOREIGN KEY (`participantId`) REFERENCES `tbl_challenge_participant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- 카운트·정원 안전장치 (STEP 9): 애플리케이션 버그가 있어도 음수·범위 밖 값이 저장되지 않게 한다
ALTER TABLE `tbl_post` ADD CONSTRAINT `chk_post_counts` CHECK (`viewCount` >= 0 AND `likeCount` >= 0 AND `commentCount` >= 0);
ALTER TABLE `tbl_comment` ADD CONSTRAINT `chk_comment_like_count` CHECK (`likeCount` >= 0);
ALTER TABLE `tbl_study_group` ADD CONSTRAINT `chk_study_group_members` CHECK (`maxMembers` BETWEEN 2 AND 50 AND `endDate` >= `startDate` AND `recruitUntil` <= `startDate`);
ALTER TABLE `tbl_challenge` ADD CONSTRAINT `chk_challenge_period` CHECK (`endDate` >= `startDate` AND `targetCount` >= 1);
