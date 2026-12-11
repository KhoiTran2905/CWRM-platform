import { Controller, Get, Logger } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiException } from '../common/errors/api.exception.js';
import { failureReason } from '../common/errors/failure-reason.js';
import { Public } from '../auth/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Kiểm tra tình trạng API và kết nối cơ sở dữ liệu' })
  @ApiResponse({
    status: 200,
    description: 'API và cơ sở dữ liệu đang hoạt động.',
    schema: {
      type: 'object',
      required: ['status'],
      properties: { status: { type: 'string', enum: ['ok'] } },
    },
  })
  @ApiResponse({
    status: 503,
    description: 'Cơ sở dữ liệu hiện không khả dụng.',
  })
  async check(): Promise<{ status: 'ok' }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok' };
    } catch (error) {
      // Nguyên nhân chỉ ghi vào log máy chủ; response không chứa thông tin này.
      this.logger.warn(
        `Health check không truy vấn được cơ sở dữ liệu: ${failureReason(error)}`,
      );
      throw new ApiException(
        'SERVICE_UNAVAILABLE',
        503,
        'Dịch vụ cơ sở dữ liệu hiện không khả dụng.',
      );
    }
  }
}
