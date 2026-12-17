import { Module } from '@nestjs/common';
import { PrismaService } from '../../service/prisma/prisma.service.js';

@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
