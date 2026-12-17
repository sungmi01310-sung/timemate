-- CreateTable
CREATE TABLE `tbl_talent` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `providerId` INTEGER NOT NULL,
    `title` VARCHAR(60) NOT NULL,
    `category` ENUM('dev', 'design', 'video', 'music', 'language', 'hobby', 'sports', 'etc') NOT NULL,
    `summary` VARCHAR(100) NOT NULL,
    `description` TEXT NOT NULL,
    `imageUrl` VARCHAR(300) NULL,
    `durationMinutes` INTEGER NOT NULL,
    `meetingType` ENUM('ONLINE', 'OFFLINE', 'BOTH') NOT NULL,
    `location` VARCHAR(50) NULL,
    `offerings` JSON NOT NULL,
    `targets` JSON NOT NULL,
    `materials` JSON NOT NULL,
    `process` JSON NOT NULL,
    `notes` JSON NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `tbl_talent_status_category_createdAt_idx`(`status`, `category`, `createdAt`),
    INDEX `tbl_talent_providerId_idx`(`providerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_talent_availability` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `talentId` INTEGER NOT NULL,
    `dayOfWeek` TINYINT NOT NULL,
    `startMinute` SMALLINT NOT NULL,
    `endMinute` SMALLINT NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,

    INDEX `tbl_talent_availability_talentId_dayOfWeek_idx`(`talentId`, `dayOfWeek`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_talent_blocked_date` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `talentId` INTEGER NOT NULL,
    `date` DATE NOT NULL,

    UNIQUE INDEX `tbl_talent_blocked_date_talentId_date_key`(`talentId`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_booking` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `talentId` INTEGER NOT NULL,
    `requesterId` INTEGER NOT NULL,
    `providerId` INTEGER NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'DISPUTED') NOT NULL DEFAULT 'PENDING',
    `message` VARCHAR(500) NOT NULL,
    `rejectReason` VARCHAR(200) NULL,
    `talentTitle` VARCHAR(60) NOT NULL,
    `durationMinutes` INTEGER NOT NULL,
    `requiredTimeCoin` INTEGER NOT NULL,
    `meetingType` ENUM('ONLINE', 'OFFLINE', 'BOTH') NOT NULL,
    `location` VARCHAR(50) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `tbl_booking_providerId_startAt_idx`(`providerId`, `startAt`),
    INDEX `tbl_booking_requesterId_startAt_idx`(`requesterId`, `startAt`),
    INDEX `tbl_booking_talentId_startAt_idx`(`talentId`, `startAt`),
    INDEX `tbl_booking_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_booking_status_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bookingId` INTEGER NOT NULL,
    `previousStatus` ENUM('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'DISPUTED') NULL,
    `newStatus` ENUM('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'DISPUTED') NOT NULL,
    `changedById` INTEGER NOT NULL,
    `reason` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tbl_booking_status_history_bookingId_createdAt_idx`(`bookingId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tbl_talent` ADD CONSTRAINT `tbl_talent_providerId_fkey` FOREIGN KEY (`providerId`) REFERENCES `tbl_member`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_talent_availability` ADD CONSTRAINT `tbl_talent_availability_talentId_fkey` FOREIGN KEY (`talentId`) REFERENCES `tbl_talent`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_talent_blocked_date` ADD CONSTRAINT `tbl_talent_blocked_date_talentId_fkey` FOREIGN KEY (`talentId`) REFERENCES `tbl_talent`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_booking` ADD CONSTRAINT `tbl_booking_talentId_fkey` FOREIGN KEY (`talentId`) REFERENCES `tbl_talent`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_booking` ADD CONSTRAINT `tbl_booking_requesterId_fkey` FOREIGN KEY (`requesterId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_booking` ADD CONSTRAINT `tbl_booking_providerId_fkey` FOREIGN KEY (`providerId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_booking_status_history` ADD CONSTRAINT `tbl_booking_status_history_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `tbl_booking`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_booking_status_history` ADD CONSTRAINT `tbl_booking_status_history_changedById_fkey` FOREIGN KEY (`changedById`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
