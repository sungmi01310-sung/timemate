-- STEP 15 결제 신뢰성: 추가만 한다 (기존 행·제약 변경 없음)
-- 1) 원장 transactionId (NULL 허용, 기존 행은 NULL 유지)  2) 멱등성 기록  3) Transactional Outbox

-- AlterTable
ALTER TABLE `tbl_coin_ledger` ADD COLUMN `transactionId` VARCHAR(36) NULL;

-- CreateTable
CREATE TABLE `tbl_idempotency_record` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberId` INTEGER NOT NULL,
    `operation` VARCHAR(40) NOT NULL,
    `idempotencyKey` VARCHAR(64) NOT NULL,
    `requestHash` CHAR(64) NOT NULL,
    `bookingId` INTEGER NULL,
    `status` ENUM('PROCESSING', 'COMPLETED') NOT NULL DEFAULT 'PROCESSING',
    `result` JSON NULL,
    `transactionId` VARCHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completedAt` DATETIME(3) NULL,

    INDEX `tbl_idempotency_record_bookingId_idx`(`bookingId`),
    UNIQUE INDEX `tbl_idempotency_record_memberId_operation_idempotencyKey_key`(`memberId`, `operation`, `idempotencyKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_outbox_event` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `eventId` CHAR(36) NOT NULL,
    `eventType` VARCHAR(50) NOT NULL,
    `aggregateType` VARCHAR(30) NOT NULL,
    `aggregateId` INTEGER NOT NULL,
    `aggregateVersion` INTEGER NOT NULL,
    `payload` JSON NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `availableAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `claimedBy` VARCHAR(64) NULL,
    `claimedUntil` DATETIME(3) NULL,
    `lastError` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `publishedAt` DATETIME(3) NULL,

    UNIQUE INDEX `tbl_outbox_event_eventId_key`(`eventId`),
    INDEX `tbl_outbox_event_status_availableAt_idx`(`status`, `availableAt`),
    INDEX `tbl_outbox_event_aggregateType_aggregateId_idx`(`aggregateType`, `aggregateId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `tbl_coin_ledger_transactionId_idx` ON `tbl_coin_ledger`(`transactionId`);

