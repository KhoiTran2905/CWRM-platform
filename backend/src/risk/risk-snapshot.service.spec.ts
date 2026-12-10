import { Logger } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { RiskInputError } from './risk.engine.js';
import { RiskSnapshotService } from './risk-snapshot.service.js';

/** C53-RV06: credential giả nằm trong message, stack, name, code và metadata của lỗi. */
const SECRET = 'mat-khau-gia';
const URL = `postgresql://cwrm:${SECRET}@db.noi-bo:5432/cwrm`;
const withMeta = (cause: object, code = 'P2010') =>
  Object.assign(new Error(`Invalid call: ${URL}`), {
    code,
    meta: { driverAdapterError: { cause } },
  });

const errors: [string, unknown, string][] = [
  ['message và stack', new Error(URL), 'RISK_EVALUATION_FAILED'],
  ['chuỗi bị ném', URL, 'RISK_EVALUATION_FAILED'],
  [
    'tên lỗi',
    Object.assign(new Error('x'), { name: URL }),
    'RISK_EVALUATION_FAILED',
  ],
  ['trường của RiskInputError', new RiskInputError(URL), 'RISK_INPUT_INVALID'],
  [
    'metadata và mã lạ',
    withMeta({ kind: URL, originalCode: URL }, URL),
    'RISK_EVALUATION_FAILED',
  ],
  [
    'nguyên nhân đã biết kèm metadata lạ',
    withMeta({
      kind: 'AuthenticationFailed',
      originalCode: '28P01',
      user: URL,
    }),
    'RISK_EVALUATION_FAILED, AuthenticationFailed (sai thông tin đăng nhập)',
  ],
  [
    'mã tự đặt nhưng đúng dạng SQLSTATE và Prisma',
    withMeta({ kind: 'AuthenticationFailed', originalCode: 'T0KEN' }, 'P8162'),
    'RISK_EVALUATION_FAILED, AuthenticationFailed (sai thông tin đăng nhập)',
  ],
];

describe('RiskSnapshotService · log lỗi đánh giá (C53-RV06)', () => {
  let logged: unknown[][];

  beforeEach(() => {
    logged = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const)
      vi.spyOn(Logger.prototype, level).mockImplementation((...args) => {
        logged.push(args);
      });
  });
  afterEach(() => vi.restoreAllMocks());

  const service = (prisma: object) =>
    new RiskSnapshotService(prisma as never, new Clock(), {
      nodeEnv: 'test',
    } as never);

  function expectSafe(target: string, code: string) {
    expect(logged).toHaveLength(1);
    expect(logged[0]).toEqual([
      expect.stringContaining(`Đánh giá risk ${target}`),
    ]);
    expect(logged[0][0]).toContain(code);
    expect(JSON.stringify(logged)).not.toMatch(
      /mat-khau-gia|noi-bo|cwrm|28P01|P2010|T0KEN|P8162/,
    );
  }

  it.each(errors)(
    'không đọc được danh sách workspace: %s',
    async (_, error, code) => {
      await service({
        workspace: { findMany: vi.fn().mockRejectedValue(error) },
      }).pollEvents();
      expectSafe('mọi workspace', code);
    },
  );

  it.each(errors)('đánh giá một workspace lỗi: %s', async (_, error, code) => {
    await service({
      workspace: { findMany: vi.fn().mockResolvedValue([{ id: 'w1' }]) },
      $transaction: vi.fn().mockRejectedValue(error),
    }).pollEvents();
    expectSafe('workspace w1', code);
  });

  it.each(errors)(
    'lỗi khi đọc risk hiện hành: %s; response không lộ chi tiết',
    async (_, error, code) => {
      const response = await service({
        $transaction: vi.fn().mockRejectedValue(error),
        riskSnapshot: { findFirst: vi.fn().mockResolvedValue(null) },
      }).getCurrent('t1', 'w1', { userId: 'u1', isManager: true });
      expectSafe('workspace w1', code);
      expect(response).toEqual({
        isCurrent: false,
        evaluationError: code.split(',')[0],
      });
    },
  );
});
