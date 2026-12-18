-- CreateTable
CREATE TABLE `tbl_chat_room` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bookingId` INTEGER NOT NULL,
    `lastMessageId` INTEGER NULL,
    `lastMessageAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `tbl_chat_room_bookingId_key`(`bookingId`),
    INDEX `tbl_chat_room_lastMessageAt_idx`(`lastMessageAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_chat_participant` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `roomId` INTEGER NOT NULL,
    `memberId` INTEGER NOT NULL,
    `lastReadMessageId` INTEGER NULL,
    `lastReadAt` DATETIME(3) NULL,
    `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_chat_participant_memberId_idx`(`memberId`),
    UNIQUE INDEX `tbl_chat_participant_roomId_memberId_key`(`roomId`, `memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_chat_message` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `roomId` INTEGER NOT NULL,
    `senderId` INTEGER NULL,
    `type` ENUM('TEXT', 'SYSTEM') NOT NULL DEFAULT 'TEXT',
    `content` VARCHAR(1000) NOT NULL,
    `clientMessageId` VARCHAR(64) NULL,
    `systemEventId` VARCHAR(64) NULL,
    `systemPayload` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `tbl_chat_message_systemEventId_key`(`systemEventId`),
    INDEX `tbl_chat_message_roomId_id_idx`(`roomId`, `id`),
    UNIQUE INDEX `tbl_chat_message_senderId_clientMessageId_key`(`senderId`, `clientMessageId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tbl_chat_room` ADD CONSTRAINT `tbl_chat_room_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `tbl_booking`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_chat_participant` ADD CONSTRAINT `tbl_chat_participant_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `tbl_chat_room`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_chat_participant` ADD CONSTRAINT `tbl_chat_participant_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_chat_message` ADD CONSTRAINT `tbl_chat_message_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `tbl_chat_room`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_chat_message` ADD CONSTRAINT `tbl_chat_message_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
