import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error('Thiếu biến môi trường bắt buộc: DATABASE_URL.');
    }
    // shortcut: trong $transaction, Prisma 7 chạy song song các query quan hệ con trên cùng client pg; pg 8 xếp hàng
    // nên vẫn đúng nhưng in DeprecationWarning "already executing a query". Giữ pg 8.x (package.json pin 8.23.1);
    // trước khi lên pg@9 phải đợi Prisma/adapter-pg tuần tự hóa query trong transaction (CWRM-54 H54-06).
    super({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  }

  onModuleDestroy(): Promise<void> {
    return this.$disconnect();
  }
}
