import { Logger } from '@nestjs/common';
import { ApiException } from '../common/errors/api.exception.js';
import { failureReason } from '../common/errors/failure-reason.js';
import { HealthController } from './health.controller.js';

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

  const adapterError = (cause: object, code = 'P2010') =>
    Object.assign(new Error('\nInvalid call:\n\npassword=mat-khau-gia'), {
      code,
      meta: { driverAdapterError: { cause } },
    });

  it('log ghi nguyên nhân đã phân loại, mã SQLSTATE và mã Prisma', () => {
    expect(
      failureReason(
        adapterError({ kind: 'AuthenticationFailed', originalCode: '28P01' }),
      ),
    ).toBe('AuthenticationFailed (sai thông tin đăng nhập) 28P01 P2010');
    expect(
      failureReason(
        adapterError({ kind: 'DatabaseNotReachable', host: '10.0.0.1' }),
      ),
    ).toBe(
      'DatabaseNotReachable (không kết nối được máy chủ cơ sở dữ liệu) P2010',
    );
  });

  it.each([
    ['message chứa URL', new Error('x\npostgresql://cwrm:mat-khau-gia@db/x')],
    ['chuỗi bị ném', 'postgresql://cwrm:mat-khau-gia@db/x'],
    ['undefined', undefined],
    ['kind lạ', adapterError({ kind: 'mat-khau-gia' })],
    ['kind kế thừa của Object', adapterError({ kind: 'constructor' })],
    ['code lạ', adapterError({}, 'mat-khau-gia')],
    [
      'originalCode lạ',
      adapterError({ kind: 'SocketTimeout', originalCode: 'mat-khau-gia' }),
    ],
  ])(
    'H54-RV01: %s không lộ credential ra log và response 503',
    async (_, error) => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      const controller = new HealthController({
        $queryRaw: vi.fn().mockRejectedValue(error),
      } as never);
      const response = await controller.check().catch((e: unknown) => e);

      expect(response).toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Dịch vụ cơ sở dữ liệu hiện không khả dụng.',
      });
      expect(warn).toHaveBeenCalledOnce();
      expect(JSON.stringify([warn.mock.calls, response])).not.toMatch(
        /mat-khau-gia|cwrm/,
      );
      warn.mockRestore();
    },
  );
});
