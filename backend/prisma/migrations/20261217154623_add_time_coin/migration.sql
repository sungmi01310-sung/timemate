-- AlterTable
ALTER TABLE `tbl_booking` ADD COLUMN `cancelledAt` DATETIME(3) NULL,
    ADD COLUMN `completedAt` DATETIME(3) NULL,
    ADD COLUMN `confirmedAt` DATETIME(3) NULL,
    ADD COLUMN `providerCompletedAt` DATETIME(3) NULL,
    ADD COLUMN `requesterCompletedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `tbl_wallet` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberId` INTEGER NOT NULL,
    `availableBalance` INTEGER NOT NULL DEFAULT 0,
    `lockedBalance` INTEGER NOT NULL DEFAULT 0,
    `totalEarned` INTEGER NOT NULL DEFAULT 0,
    `totalSpent` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tbl_wallet_memberId_key`(`memberId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_coin_ledger` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `walletId` INTEGER NOT NULL,
    `bookingId` INTEGER NULL,
    `type` ENUM('INITIAL_GRANT', 'LOCK', 'REFUND', 'SETTLE_SPEND', 'SETTLE_EARN') NOT NULL,
    `availableDelta` INTEGER NOT NULL,
    `lockedDelta` INTEGER NOT NULL,
    `availableBalanceAfter` INTEGER NOT NULL,
    `lockedBalanceAfter` INTEGER NOT NULL,
    `description` VARCHAR(200) NOT NULL,
    `idempotencyKey` VARCHAR(100) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `tbl_coin_ledger_idempotencyKey_key`(`idempotencyKey`),
    INDEX `tbl_coin_ledger_walletId_createdAt_idx`(`walletId`, `createdAt`),
    INDEX `tbl_coin_ledger_bookingId_idx`(`bookingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_coin_lock` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bookingId` INTEGER NOT NULL,
    `walletId` INTEGER NOT NULL,
    `amount` INTEGER NOT NULL,
    `status` ENUM('LOCKED', 'RELEASED', 'SETTLED') NOT NULL DEFAULT 'LOCKED',
    `lockedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `releasedAt` DATETIME(3) NULL,
    `settledAt` DATETIME(3) NULL,

    UNIQUE INDEX `tbl_coin_lock_bookingId_key`(`bookingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_settlement` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bookingId` INTEGER NOT NULL,
    `requesterId` INTEGER NOT NULL,
    `providerId` INTEGER NOT NULL,
    `amount` INTEGER NOT NULL,
    `settledAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `tbl_settlement_bookingId_key`(`bookingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_trade_dispute` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bookingId` INTEGER NOT NULL,
    `reportedById` INTEGER NOT NULL,
    `reason` ENUM('NO_SHOW', 'NOT_AS_DESCRIBED', 'INCOMPLETE', 'MISCONDUCT', 'OTHER') NOT NULL,
    `description` VARCHAR(1000) NOT NULL,
    `status` ENUM('OPEN', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolvedAt` DATETIME(3) NULL,

    UNIQUE INDEX `tbl_trade_dispute_bookingId_key`(`bookingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tbl_wallet` ADD CONSTRAINT `tbl_wallet_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_coin_ledger` ADD CONSTRAINT `tbl_coin_ledger_walletId_fkey` FOREIGN KEY (`walletId`) REFERENCES `tbl_wallet`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_coin_ledger` ADD CONSTRAINT `tbl_coin_ledger_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `tbl_booking`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_coin_lock` ADD CONSTRAINT `tbl_coin_lock_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `tbl_booking`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_coin_lock` ADD CONSTRAINT `tbl_coin_lock_walletId_fkey` FOREIGN KEY (`walletId`) REFERENCES `tbl_wallet`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_settlement` ADD CONSTRAINT `tbl_settlement_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `tbl_booking`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_trade_dispute` ADD CONSTRAINT `tbl_trade_dispute_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `tbl_booking`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_trade_dispute` ADD CONSTRAINT `tbl_trade_dispute_reportedById_fkey` FOREIGN KEY (`reportedById`) REFERENCES `tbl_member`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- 음수 잔액 방지 (Prisma 스키마로는 표현할 수 없어 직접 추가) — 코드 버그가 있어도 DB 가 마지막으로 막는다
ALTER TABLE `tbl_wallet` ADD CONSTRAINT `chk_wallet_available_nonneg` CHECK (`availableBalance` >= 0);
ALTER TABLE `tbl_wallet` ADD CONSTRAINT `chk_wallet_locked_nonneg` CHECK (`lockedBalance` >= 0);
ALTER TABLE `tbl_coin_lock` ADD CONSTRAINT `chk_coin_lock_amount_pos` CHECK (`amount` > 0);
ALTER TABLE `tbl_settlement` ADD CONSTRAINT `chk_settlement_amount_pos` CHECK (`amount` > 0);
