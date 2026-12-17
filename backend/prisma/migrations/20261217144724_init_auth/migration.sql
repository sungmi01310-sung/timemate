-- CreateTable
CREATE TABLE `tbl_member` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberEmail` VARCHAR(191) NOT NULL,
    `memberName` VARCHAR(50) NOT NULL,
    `memberNickname` VARCHAR(30) NOT NULL,
    `memberProfile` VARCHAR(500) NULL,
    `memberIntroduction` VARCHAR(500) NULL,
    `memberRole` ENUM('USER', 'ADMIN') NOT NULL DEFAULT 'USER',
    `memberStatus` ENUM('ACTIVE', 'SUSPENDED', 'WITHDRAWN') NOT NULL DEFAULT 'ACTIVE',
    `termsVersion` VARCHAR(20) NOT NULL,
    `termsAgreedAt` DATETIME(3) NOT NULL,
    `privacyAgreedAt` DATETIME(3) NOT NULL,
    `marketingAgreed` BOOLEAN NOT NULL DEFAULT false,
    `marketingAgreedAt` DATETIME(3) NULL,
    `onboardingCompleted` BOOLEAN NOT NULL DEFAULT false,
    `offerIntroduction` VARCHAR(500) NULL,
    `memberCreatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `memberUpdatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tbl_member_memberEmail_key`(`memberEmail`),
    UNIQUE INDEX `tbl_member_memberNickname_key`(`memberNickname`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_auth_account` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberProvider` ENUM('LOCAL') NOT NULL,
    `memberProviderId` VARCHAR(191) NULL,
    `memberPassword` VARCHAR(100) NULL,
    `memberId` INTEGER NOT NULL,

    UNIQUE INDEX `tbl_auth_account_memberId_memberProvider_key`(`memberId`, `memberProvider`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_member_category` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberId` INTEGER NOT NULL,
    `category` ENUM('dev', 'design', 'video', 'music', 'language', 'hobby', 'sports', 'etc') NOT NULL,
    `kind` ENUM('INTEREST', 'OFFER') NOT NULL,

    UNIQUE INDEX `tbl_member_category_memberId_category_kind_key`(`memberId`, `category`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tbl_member_skill` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `memberId` INTEGER NOT NULL,
    `name` VARCHAR(30) NOT NULL,

    UNIQUE INDEX `tbl_member_skill_memberId_name_key`(`memberId`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tbl_auth_account` ADD CONSTRAINT `tbl_auth_account_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_member_category` ADD CONSTRAINT `tbl_member_category_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tbl_member_skill` ADD CONSTRAINT `tbl_member_skill_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `tbl_member`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
