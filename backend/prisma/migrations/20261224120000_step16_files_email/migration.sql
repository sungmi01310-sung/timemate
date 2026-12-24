-- AlterTable
ALTER TABLE `tbl_chat_message` ADD COLUMN `attachmentId` INTEGER NULL,
    MODIFY `type` ENUM('TEXT', 'SYSTEM', 'IMAGE') NOT NULL DEFAULT 'TEXT';

-- AlterTable
ALTER TABLE `tbl_member` ADD COLUMN `emailVerifiedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `tbl_file_asset` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `publicId` CHAR(36) NOT NULL,
    `ownerId` INTEGER NOT NULL,
    `purpose` ENUM('PROFILE', 'TALENT', 'COMMUNITY', 'GROUP', 'CHALLENGE', 'CHAT') NOT NULL,
    `status` ENUM('PENDING', 'UPLOADED', 'VERIFIED', 'FAILED', 'DELETED') NOT NULL DEFAULT 'PENDING',
    `driver` VARCHAR(10) NOT NULL,
    `bucket` VARCHAR(63) NULL,
    `stagingKey` VARCHAR(200) NOT NULL,
    `objectKey` VARCHAR(200) NULL,
    `originalName` VARCHAR(100) NULL,
    `declaredType` VARCHAR(20) NOT NULL,
    `declaredSize` INTEGER NOT NULL,
    `mimeType` VARCHAR(20) NULL,
    `size` INTEGER NULL,
    `width` INTEGER NULL,
    `height` INTEGER NULL,
    `checksum` CHAR(64) NULL,
    `chatRoomId` INTEGER NULL,
    `refType` VARCHAR(20) NULL,
    `refId` INTEGER NULL,
    `failReason` VARCHAR(40) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `verifiedAt` DATETIME(3) NULL,
    `deletedAt` DATETIME(3) NULL,
    `purgedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tbl_file_asset_publicId_key`(`publicId`),
    UNIQUE INDEX `tbl_file_asset_objectKey_key`(`objectKey`),
    INDEX `tbl_file_asset_ownerId_status_idx`(`ownerId`, `status`),
    INDEX `tbl_file_asset_status_expiresAt_idx`(`status`, `expiresAt`),
    INDEX `tbl_file_asset_refType_refId_idx`(`refType`, `refId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `tbl_chat_message_attachmentId_key` ON `tbl_chat_message`(`attachmentId`);

-- AddForeignKey
ALTER TABLE `tbl_chat_message` ADD CONSTRAINT `tbl_chat_message_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `tbl_file_asset`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_file_asset` ADD CONSTRAINT `tbl_file_asset_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

