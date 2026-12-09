import { ApiException } from '../common/errors/api.exception.js';
import { failureReason, HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('trả trạng thái thành công khi truy vấn cơ sở dữ liệu được', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([]) };
    const controller = new HealthController(prisma as never);

    await expect(controller.check()).resolves.toEqual({ status: 'ok' });
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
  });

  it('trả SERVICE_UNAVAILABLE khi truy vấn cơ sở dữ liệu lỗi', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockRejectedValue(new Error('lỗi kết nối nội bộ')),
    };
    const controller = new HealthController(prisma as never);

    await expect(controller.check()).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    } satisfies Partial<ApiException>);
  });

  it('lấy nguyên nhân từ driverAdapterError của Prisma thay vì dòng trống đầu message', () => {
    const error = Object.assign(
      new Error(
        '\nInvalid `prisma.$queryRaw()` invocation:\n\n\nRaw query failed. Code: `28P01`. Message: `password authentication failed`',
      ),
      {
        code: 'P2010',
        meta: {
          driverAdapterError: {
            cause: {
              kind: 'AuthenticationFailed',
              originalCode: '28P01',
              user: 'cwrm',
            },
          },
        },
      },
    );
    expect(failureReason(error)).toBe('AuthenticationFailed 28P01 P2010');
    expect(
      failureReason(
        new Error("\nInvalid call:\n\nCan't reach database server"),
      ),
    ).toBe("Can't reach database server");
    expect(failureReason('x')).toBe('lỗi không xác định');
  });
});
