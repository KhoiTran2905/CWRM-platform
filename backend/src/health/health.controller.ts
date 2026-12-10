import { Controller, Get, Logger } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiException } from '../common/errors/api.exception.js';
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

/** Các nguyên nhân mất kết nối mà driver adapter phân loại; chỉ những giá trị này được ghi vào log (H54-RV01). */
const KNOWN_CAUSES = new Map([
  ['DatabaseNotReachable', 'không kết nối được máy chủ cơ sở dữ liệu'],
  ['ConnectionClosed', 'kết nối bị đóng'],
  ['SocketTimeout', 'kết nối quá thời gian chờ'],
  ['TlsConnectionError', 'lỗi TLS'],
  ['TooManyConnections', 'hết kết nối khả dụng'],
  ['AuthenticationFailed', 'sai thông tin đăng nhập'],
  ['DatabaseAccessDenied', 'không có quyền vào cơ sở dữ liệu'],
  ['DatabaseDoesNotExist', 'cơ sở dữ liệu không tồn tại'],
]);

/**
 * Lý do cho log: thông báo cố định của nguyên nhân đã biết, kèm mã SQLSTATE và mã Prisma đúng định dạng.
 * error.message và phần còn lại của meta có thể chứa URL, user hay mật khẩu nên không bao giờ được ghi.
 */
export function failureReason(error: unknown): string {
  const { code, meta } = (error ?? {}) as {
    code?: unknown;
    meta?: {
      driverAdapterError?: {
        cause?: { kind?: unknown; originalCode?: unknown };
      };
    };
  };
  const cause = meta?.driverAdapterError?.cause;
  const known = KNOWN_CAUSES.get(cause?.kind as string);
  const matching = (value: unknown, format: RegExp) =>
    typeof value === 'string' && format.test(value) ? value : undefined;
  return [
    known
      ? `${cause!.kind as string} (${known})`
      : 'nguyên nhân không xác định',
    known && matching(cause!.originalCode, /^[0-9A-Z]{5}$/),
    matching(code, /^P\d{4}$/),
  ]
    .filter(Boolean)
    .join(' ');
}
