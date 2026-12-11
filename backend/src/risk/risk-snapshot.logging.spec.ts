import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Clock } from '../common/clock.js';
import type { AppEnv } from '../config/env.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { RiskInputError } from './risk.engine.js';
import { RiskSnapshotService } from './risk-snapshot.service.js';

const workspaceId = 'c26ba43b-cd9f-44ad-a317-461b50ae99ec';
const taskId = '73ba3b14-6268-427c-a0c5-fbe855882ccc';
const marker = 'synthetic-password=rv06-test';
const secretError = Object.assign(new Error(marker), {
  stack: 'postgresql://synthetic:' + marker + '@localhost/test',
});

function fixture(nodeEnv: AppEnv['nodeEnv'] = 'test') {
  const prisma = {
    workspace: {
      findMany: vi.fn().mockResolvedValue([{ id: workspaceId }]),
    },
    riskSnapshot: { findFirst: vi.fn().mockResolvedValue(null) },
    task: { findUniqueOrThrow: vi.fn().mockResolvedValue({ status: 'TO_DO' }) },
    $transaction: vi.fn(),
  };
  const clock: Clock = { now: () => new Date('2026-12-10T00:00:00Z') };
  const service = new RiskSnapshotService(
    prisma as unknown as PrismaService,
    clock,
    { nodeEnv } as AppEnv,
  );
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  return { prisma, service, warn };
}

afterEach(() => vi.restoreAllMocks());

describe('Risk Snapshot diagnostic logging (C53-RV06)', () => {
  it('logs workspace discovery failure once and resumes evaluation after recovery', async () => {
    const { prisma, service, warn } = fixture();
    const evaluate = vi
      .spyOn(service, 'evaluateWorkspace')
      .mockResolvedValue(new Map());
    prisma.workspace.findMany.mockRejectedValueOnce(secretError);
    prisma.workspace.findMany.mockRejectedValueOnce('credential ' + marker);

    await service.pollEvents();
    await service.pollEvents();
    expect(warn.mock.calls).toEqual([
      [
        'Đánh giá risk mọi workspace thất bại (EVENT): RISK_EVALUATION_FAILED, nguyên nhân không xác định',
      ],
    ]);
    expect(warn.mock.calls.flat().join(' ')).not.toContain(marker);

    await service.pollEvents();
    expect(evaluate).toHaveBeenCalledOnce();
  });

  it('logs only the controlled diagnostic for workspace evaluation and manual failures', async () => {
    const { service, warn } = fixture();
    const evaluate = vi.spyOn(service, 'evaluateWorkspace');
    evaluate.mockRejectedValueOnce({ token: marker });
    evaluate.mockRejectedValueOnce(secretError);
    evaluate.mockResolvedValueOnce(new Map());
    evaluate.mockRejectedValueOnce(
      Object.assign(new RiskInputError('progress'), {
        message: marker,
        stack: marker,
      }),
    );

    await service.runHourly();
    await service.pollEvents();
    await service.pollEvents();
    await expect(
      service.evaluateManual(taskId, workspaceId, {
        userId: workspaceId,
        isManager: true,
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(warn.mock.calls).toEqual([
      [
        `Đánh giá risk workspace ${workspaceId} thất bại (HOURLY): RISK_EVALUATION_FAILED, nguyên nhân không xác định`,
      ],
      [
        `Đánh giá risk workspace ${workspaceId} thất bại (MANUAL): RISK_INPUT_INVALID, nguyên nhân không xác định`,
      ],
    ]);
    expect(warn.mock.calls.flat().join(' ')).not.toContain(marker);
  });

  it('logs a safe diagnostic when reading current risk fails and keeps the stale response semantics', async () => {
    const { prisma, service, warn } = fixture();
    prisma.$transaction.mockRejectedValueOnce(secretError);
    const result = await service.getCurrent(taskId, workspaceId, {
      userId: workspaceId,
      isManager: true,
    });

    expect(result).toEqual({
      isCurrent: false,
      evaluationError: 'RISK_EVALUATION_FAILED',
    });
    expect(warn.mock.calls).toEqual([
      [
        `Đánh giá risk workspace ${workspaceId} (khi đọc) thất bại (EVENT): RISK_EVALUATION_FAILED, nguyên nhân không xác định`,
      ],
    ]);
    expect(warn.mock.calls.flat().join(' ')).not.toContain(marker);
  });
});

describe('Risk Snapshot khởi động (NQ05)', () => {
  it('đánh giá HOURLY ngay khi khởi động, không chờ hết chu kỳ đầu', async () => {
    const { service } = fixture('production');
    const evaluate = vi
      .spyOn(service, 'evaluateWorkspace')
      .mockResolvedValue(new Map());
    service.onApplicationBootstrap();
    try {
      await vi.waitFor(() =>
        expect(evaluate).toHaveBeenCalledWith(
          workspaceId,
          'HOURLY',
          expect.any(Date),
        ),
      );
    } finally {
      service.onModuleDestroy();
    }
  });
});
