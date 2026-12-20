-- CreateTable
CREATE TABLE `tbl_notification` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `recipientId` INTEGER NOT NULL,
    `actorId` INTEGER NULL,
    `category` ENUM('BOOKING', 'COIN', 'CHAT', 'COMMUNITY', 'CHALLENGE', 'SYSTEM') NOT NULL,
    `type` VARCHAR(40) NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `content` VARCHAR(300) NOT NULL,
    `referenceType` VARCHAR(30) NULL,
    `referenceId` INTEGER NULL,
    `linkUrl` VARCHAR(200) NULL,
    `eventKey` VARCHAR(120) NOT NULL,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deletedAt` DATETIME(3) NULL,

    INDEX `tbl_notification_recipientId_deletedAt_createdAt_idx`(`recipientId`, `deletedAt`, `createdAt`),
    INDEX `tbl_notification_recipientId_readAt_idx`(`recipientId`, `readAt`),
    INDEX `tbl_notification_actorId_idx`(`actorId`),
    UNIQUE INDEX `tbl_notification_recipientId_eventKey_key`(`recipientId`, `eventKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tbl_notification` ADD CONSTRAINT `tbl_notification_recipientId_fkey` FOREIGN KEY (`recipientId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_notification` ADD CONSTRAINT `tbl_notification_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `tbl_member`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
