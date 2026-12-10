import {
  ArgumentsHost,
  BadRequestException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ApiException } from '../errors/api.exception.js';
import { ApiExceptionFilter } from './api-exception.filter.js';

function makeHost() {
  const response = {
    status: vi.fn(),
    json: vi.fn(),
  };
  response.status.mockReturnValue(response);
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  return { host, response };
}

describe('ApiExceptionFilter', () => {
  it('đưa lỗi validation vào phong bì thống nhất kèm danh sách field', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();

    filter.catch(
      new BadRequestException({
        message: { email: ['Phải là email hợp lệ.'] },
      }),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu gửi lên không hợp lệ.',
        details: { fields: { email: ['Phải là email hợp lệ.'] } },
      },
    });
  });

  it('chuẩn hóa lỗi 404 thành NOT_FOUND', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();

    filter.catch(new NotFoundException(), host);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'NOT_FOUND',
        message: 'Không tìm thấy tài nguyên được yêu cầu.',
        details: {},
      },
    });
  });

  it('giữ nguyên mã, HTTP status và chi tiết của ApiException', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();

    filter.catch(
      new ApiException(
        'VERSION_CONFLICT',
        409,
        'Dữ liệu đã thay đổi, hãy tải lại.',
        {
          currentVersion: 4,
        },
      ),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'VERSION_CONFLICT',
        message: 'Dữ liệu đã thay đổi, hãy tải lại.',
        details: { currentVersion: 4 },
      },
    });
  });

  it('lỗi 4xx khác của tầng HTTP không mang mã INTERNAL_ERROR', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();

    filter.catch(new PayloadTooLargeException(), host);

    expect(response.status).toHaveBeenCalledWith(413);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Yêu cầu không hợp lệ.',
        details: {},
      },
    });
  });

  it('không trả thông tin nội bộ khi gặp lỗi không lường trước', () => {
    const logError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const filter = new ApiExceptionFilter();
    const { host, response } = makeHost();

    filter.catch(new Error('mật khẩu hoặc stack bí mật'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
        details: {},
      },
    });
    expect(JSON.stringify(response.json.mock.calls)).not.toContain(
      'mật khẩu hoặc stack bí mật',
    );
    expect(logError).toHaveBeenCalledOnce();
    logError.mockRestore();
  });

  describe('log lỗi 500 không lộ dữ liệu nhạy cảm (CWRM-54)', () => {
    afterEach(() => vi.restoreAllMocks());

    const secret = 'mat-khau-gia';
    const url = `postgresql://cwrm:${secret}@localhost/cwrm`;
    const cases: Array<[string, unknown, string]> = [
      ['message của Error', new TypeError(url), 'TypeError'],
      [
        'message nhiều dòng giả dạng một dòng vị trí',
        new Error(`${url}\n    at file:///${secret}:1:1`),
        'Error',
      ],
      [
        'stack bị gán lại',
        Object.assign(new Error('x'), { stack: `${url}\n    at ${url}:1:1` }),
        'Error',
      ],
      [
        'meta và cause của lỗi database',
        Object.assign(new Error(url, { cause: url }), {
          code: secret,
          meta: {
            driverAdapterError: { cause: { kind: url, originalCode: secret } },
          },
        }),
        'Error',
      ],
      [
        'HttpException 500',
        new InternalServerErrorException(url, { cause: url }),
        'InternalServerErrorException',
      ],
      ['giá trị ném ra không phải Error', url, 'không rõ loại'],
    ];

    it.each(cases)('%s', (_name, exception, type) => {
      const logError = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const { host, response } = makeHost();

      new ApiExceptionFilter().catch(exception, host);

      expect(logError).toHaveBeenCalledOnce();
      expect(logError.mock.calls[0][0]).toContain(
        `${type}, nguyên nhân không xác định.`,
      );
      expect(logError.mock.calls.flat().join('\n')).not.toContain(secret);
      expect(response.status).toHaveBeenCalledWith(500);
      expect(response.json).toHaveBeenCalledWith({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
          details: {},
        },
      });
    });

    it('vẫn ghi vị trí trong mã để tìm nguyên nhân', () => {
      const logError = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const error = new Error(url);
      error.stack = `Error: ${url}\n    at async TaskService.create (file:///app/dist/task/task.service.js:10:5)\n    at node:internal/process:1:2`;

      new ApiExceptionFilter().catch(error, makeHost().host);

      expect(logError.mock.calls[0][1]).toBe(
        'Error\n    at async TaskService.create (file:///app/dist/task/task.service.js:10:5)\n    at node:internal/process:1:2',
      );
    });
  });
});
