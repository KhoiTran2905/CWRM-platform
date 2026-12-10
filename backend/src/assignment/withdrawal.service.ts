import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { isUniqueViolation } from '../common/errors/prisma-errors.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import { pageArgs } from '../common/pagination.dto.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ASSIGNMENT_SELECT,
  assertAssignable,
  assertOtherResponsible,
  bumpTask,
  forbidden,
  lockAssignment,
} from './assignment.service.js';
import type { ReasonVersionRequest } from './assignment.dto.js';
import type { VersionActionRequest } from './open-work.dto.js';
import type {
  WithdrawalDecisionRequest,
  WithdrawalListQuery,
  WithdrawalRejectRequest,
} from './withdrawal.dto.js';

type Db = Prisma.TransactionClient;

const WITHDRAWAL_SELECT = {
  id: true,
  assignmentId: true,
  reason: true,
  status: true,
  decidedByUserId: true,
  decidedAt: true,
  decisionReason: true,
  version: true,
  createdAt: true,
  assignment: {
    select: {
      taskId: true,
      userId: true,
      task: { select: { title: true } },
      user: { select: { displayName: true } },
    },
  },
} as const;

type WithdrawalRow = Prisma.WithdrawalRequestGetPayload<{
  select: typeof WITHDRAWAL_SELECT;
}>;

@Injectable()
export class WithdrawalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /**
   * ASSIGNMENT_OWNER: chủ một R Accepted còn hiệu lực xin rút; PENDING không kết thúc trách nhiệm.
   * expectedVersion là version của assignment; một assignment tối đa một request PENDING (partial unique).
   */
  create(
    assignmentId: string,
    actorUserId: string,
    input: ReasonVersionRequest,
  ) {
    return this.prisma
      .$transaction(async (tx) => {
        const { task, assignment } = await lockAssignment(tx, assignmentId);
        if (assignment.user_id !== actorUserId) throw forbidden();
        if (assignment.version !== input.expectedVersion) {
          throw versionConflict(assignment.version);
        }
        if (assignment.ended_at || assignment.status !== 'ACCEPTED') {
          throw new ApiException(
            'INVALID_STATE_TRANSITION',
            422,
            'Chỉ xin rút được khi đang là R Accepted còn hiệu lực.',
            { currentStatus: assignment.status },
          );
        }
        assertAssignable(task.status);
        const now = this.clock.now();
        const row = await tx.withdrawalRequest.create({
          data: {
            assignmentId,
            reason: input.reason,
            status: 'PENDING',
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          select: WITHDRAWAL_SELECT,
        });
        await this.audit.append(tx, {
          actorUserId,
          objectType: 'WITHDRAWAL_REQUEST',
          objectId: row.id,
          action: 'WITHDRAWAL_REQUESTED',
          after: { assignmentId, status: 'PENDING', version: 1 },
          reason: input.reason,
          at: now,
        });
        return formatWithdrawal(row);
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) {
          throw new ApiException(
            'UNIQUE_CONFLICT',
            409,
            'Assignment này đã có yêu cầu rút việc đang chờ duyệt.',
            { assignmentId },
          );
        }
        throw error;
      });
  }

  /** WORKSPACE_MANAGER (guard đã kiểm): mọi request của task thuộc workspace. */
  async list(workspaceId: string, query: WithdrawalListQuery) {
    const where: Prisma.WithdrawalRequestWhereInput = {
      assignment: {
        task: {
          team: { workspaceId },
          ...(query.taskId ? { id: query.taskId } : {}),
        },
      },
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.withdrawalRequest.count({ where }),
      this.prisma.withdrawalRequest.findMany({
        where,
        select: WITHDRAWAL_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
    ]);
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: rows.map(formatWithdrawal),
    };
  }

  /** SELF: chỉ chủ assignment hủy request PENDING; không đổi assignment. */
  cancel(requestId: string, actorUserId: string, input: VersionActionRequest) {
    return this.prisma.$transaction(async (tx) => {
      const { request, assignment } = await lockWithdrawal(tx, requestId);
      if (assignment.user_id !== actorUserId) throw forbidden();
      assertVersionAndPending(request, input.expectedVersion);
      return this.decide(tx, request, actorUserId, 'CANCELLED', null);
    });
  }

  /** Từ chối giữ nguyên R; được ở mọi status task vì không đổi trách nhiệm. */
  reject(
    requestId: string,
    actorUserId: string,
    input: WithdrawalRejectRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { request } = await lockWithdrawal(tx, requestId);
      assertVersionAndPending(request, input.expectedVersion);
      return this.decide(
        tx,
        request,
        actorUserId,
        'REJECTED',
        input.decisionReason,
      );
    });
  }

  /**
   * Duyệt kết thúc assignment (WITHDRAWN) cùng transaction. R cuối không rút được khi chưa có R Accepted khác:
   * Manager dùng replacement, Accept replacement sẽ đóng request này.
   */
  approve(
    requestId: string,
    actorUserId: string,
    input: WithdrawalDecisionRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, request, assignment } = await lockWithdrawal(tx, requestId);
      assertVersionAndPending(request, input.expectedVersion);
      assertAssignable(task.status);
      await assertOtherResponsible(tx, task.id, assignment.id);

      const now = this.clock.now();
      const ended = await tx.assignment.update({
        where: { id: assignment.id },
        data: {
          endedAt: now,
          endedByUserId: actorUserId,
          endedReason: 'WITHDRAWN',
          version: { increment: 1 },
          updatedAt: now,
        },
        select: ASSIGNMENT_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: assignment.id,
        action: 'ASSIGNMENT_WITHDRAWN',
        before: { status: assignment.status, version: assignment.version },
        after: {
          status: ended.status,
          endedReason: ended.endedReason,
          withdrawalRequestId: request.id,
          version: ended.version,
        },
        reason: input.decisionReason ?? null,
        at: now,
      });
      const result = await this.decide(
        tx,
        request,
        actorUserId,
        'APPROVED',
        input.decisionReason ?? null,
      );
      await bumpTask(tx, task.id, now);
      return result;
    });
  }

  private async decide(
    tx: Db,
    request: LockedWithdrawal,
    actorUserId: string,
    status: 'APPROVED' | 'REJECTED' | 'CANCELLED',
    decisionReason: string | null,
  ) {
    const now = this.clock.now();
    const row = await tx.withdrawalRequest.update({
      where: { id: request.id },
      data: {
        status,
        decidedByUserId: actorUserId,
        decidedAt: now,
        decisionReason,
        version: { increment: 1 },
        updatedAt: now,
      },
      select: WITHDRAWAL_SELECT,
    });
    await this.audit.append(tx, {
      actorUserId,
      objectType: 'WITHDRAWAL_REQUEST',
      objectId: request.id,
      action: `WITHDRAWAL_${status}`,
      before: { status: 'PENDING', version: request.version },
      after: { status, version: row.version },
      reason: decisionReason,
      at: now,
    });
    return formatWithdrawal(row);
  }
}

interface LockedWithdrawal {
  id: string;
  status: string;
  version: number;
}

/** Thứ tự khóa task → assignment → request, cùng thứ tự với các thao tác assignment khác. */
async function lockWithdrawal(tx: Db, requestId: string) {
  const ref = await tx.withdrawalRequest.findUnique({
    where: { id: requestId },
    select: { assignmentId: true },
  });
  if (!ref) throw withdrawalNotFound();
  const { task, assignment } = await lockAssignment(tx, ref.assignmentId);
  const [request] = await tx.$queryRaw<LockedWithdrawal[]>`
    SELECT id, status::text AS status, version
    FROM withdrawal_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
  if (!request) throw withdrawalNotFound();
  return { task, assignment, request };
}

function assertVersionAndPending(
  request: LockedWithdrawal,
  expectedVersion: number,
) {
  if (request.version !== expectedVersion) {
    throw versionConflict(request.version);
  }
  if (request.status !== 'PENDING') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Yêu cầu rút việc không còn ở trạng thái PENDING.',
      { currentStatus: request.status },
    );
  }
}

function withdrawalNotFound(): ApiException {
  return new ApiException(
    'NOT_FOUND',
    404,
    'Không tìm thấy yêu cầu rút việc được yêu cầu.',
  );
}

/** WithdrawalRequest theo schema của contract. */
function formatWithdrawal(row: WithdrawalRow) {
  return {
    id: row.id,
    assignmentId: row.assignmentId,
    taskId: row.assignment.taskId,
    taskTitle: row.assignment.task.title,
    requesterUserId: row.assignment.userId,
    requesterDisplayName: row.assignment.user.displayName,
    reason: row.reason,
    status: row.status,
    decidedByUserId: row.decidedByUserId,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionReason: row.decisionReason,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
  };
}
