import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AI_PROCESSING_LEASE_MS,
  AI_RETENTION_INTERVAL_MS,
} from './ai.constants.js';

@Injectable()
export class AiRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiRetentionService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.sweep();
    this.timer = setInterval(() => {
      void this.sweep();
    }, AI_RETENTION_INTERVAL_MS).unref();
  }

  private async sweep(): Promise<void> {
    try {
      await this.purgeExpired();
    } catch {
      this.logger.error('Không thể dọn dữ liệu AI đã hết hạn.');
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async purgeExpired(): Promise<number> {
    const now = this.clock.now();
    const { count } = await this.prisma.aiThread.deleteMany({
      where: {
        OR: [
          { expiresAt: { lte: now } },
          {
            lastMessageAt: null,
            processingStartedAt: {
              lte: new Date(now.getTime() - AI_PROCESSING_LEASE_MS),
            },
          },
        ],
      },
    });
    return count;
  }
}
