import { Injectable } from '@nestjs/common';
import {
  forbidden,
  lockTask,
  type LockedTask,
} from '../assignment/assignment.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { WorkspaceAccess } from '../workspace/workspace.decorators.js';
import type { VersionActionRequest } from '../assignment/open-work.dto.js';
import type { ReturnTaskRequest, SubmitReviewRequest } from './task.dto.js';
import {
  assertAccountableManager,
  presentTask,
  TASK_SELECT,
} from './task.service.js';
import { TaskRiskReader } from './task-risk.reader.js';

type Db = Prisma.TransactionClient;

interface WorkflowState {
  task: LockedTask;
  accountableUserId: string;
  progress: number;
  responsible: Array<{
    id: string;
    userId: string;
    confirmedAt: Date | null;
  }>;
  openBlockerCount: number;
}

/**
 * Chuyển trạng thái Task theo luồng Review (WP-026): Start, Submit Review, Approve, Return.
 * Mọi thao tác khóa task FOR UPDATE trước khi đọc R/blocker, nên chạy tuần tự với Accept, confirm và checklist.
 */
@Injectable()
export class TaskWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly risk: TaskRiskReader,
  ) {}

  /** WORKSPACE_MANAGER hoặc TASK_RESPONSIBLE; TO_DO, A hợp lệ, có ít nhất một R Accepted. Accept không tự Start. */
  start(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: VersionActionRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const state = await loadState(tx, taskId);
      const isResponsible = state.responsible.some(
        (r) => r.userId === actorUserId,
      );
      if (access.role !== 'MANAGER' && !isResponsible) throw forbidden();
      assertVersion(state.task, input.expectedVersion);
      assertStatus(state.task, 'TO_DO', 'Chỉ Start được task TO_DO.');
      await assertAccountableManager(
        tx,
        state.task.workspace_id,
        state.task.team_id,
        state.accountableUserId,
      );
      if (state.responsible.length === 0) {
        throw new ApiException(
          'NO_ACCEPTED_RESPONSIBLE',
          422,
          'Task cần ít nhất một R đã Accept trước khi Start.',
        );
      }
      // Dependency chỉ thêm/gỡ khi successor TO_DO và khóa task này, nên tập predecessor không đổi giữa chừng.
      const pending = await tx.taskDependency.findMany({
        where: {
          successorTaskId: taskId,
          predecessor: { status: { not: 'DONE' } },
        },
        select: { predecessorTaskId: true },
        orderBy: { predecessorTaskId: 'asc' },
      });
      if (pending.length > 0) {
        throw new ApiException(
          'PREDECESSOR_NOT_DONE',
          422,
          'Chưa thể Start vì predecessor trực tiếp chưa Done.',
          { predecessorTaskIds: pending.map((d) => d.predecessorTaskId) },
        );
      }
      const now = this.clock.now();
      return this.transition(tx, access, actorUserId, state, {
        action: 'TASK_STARTED',
        data: {
          status: 'IN_PROGRESS',
          startedAt: now,
          currentInProgressSince: now,
        },
        now,
      });
    });
  }

  /** TASK_RESPONSIBLE; IN_PROGRESS, progress 100, mọi R đã xác nhận, không còn blocker OPEN. */
  submitReview(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: SubmitReviewRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const state = await loadState(tx, taskId);
      if (!state.responsible.some((r) => r.userId === actorUserId)) {
        throw forbidden();
      }
      assertVersion(state.task, input.expectedVersion);
      assertStatus(
        state.task,
        'IN_PROGRESS',
        'Chỉ gửi Review được khi task IN_PROGRESS.',
      );
      if (state.progress !== 100) {
        throw new ApiException(
          'PROGRESS_NOT_COMPLETE',
          422,
          'Progress phải đạt 100% trước khi gửi Review.',
          { progress: state.progress },
        );
      }
      const unconfirmed = state.responsible
        .filter((r) => !r.confirmedAt)
        .map((r) => r.id);
      if (unconfirmed.length > 0) {
        throw new ApiException(
          'RESPONSIBLE_CONFIRMATION_MISSING',
          422,
          'Mọi R Accepted phải xác nhận phần việc trước khi gửi Review.',
          { assignmentIds: unconfirmed },
        );
      }
      if (state.openBlockerCount > 0) {
        throw new ApiException(
          'OPEN_BLOCKERS_EXIST',
          422,
          'Task còn blocker OPEN nên chưa gửi Review được.',
          { openBlockerCount: state.openBlockerCount },
        );
      }
      const now = this.clock.now();
      return this.transition(tx, access, actorUserId, state, {
        action: 'TASK_SUBMITTED_FOR_REVIEW',
        data: {
          status: 'REVIEW',
          currentInProgressSince: null,
          currentReviewSince: now,
          ...(input.resultText !== undefined
            ? { resultText: input.resultText }
            : {}),
          ...(input.resultUrl !== undefined
            ? { resultUrl: input.resultUrl }
            : {}),
        },
        now,
      });
    });
  }

  /** TASK_ACCOUNTABLE; REVIEW → DONE, ghi completedAt. */
  approve(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: VersionActionRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const state = await this.lockAsAccountable(
        tx,
        taskId,
        actorUserId,
        input.expectedVersion,
      );
      const now = this.clock.now();
      return this.transition(tx, access, actorUserId, state, {
        action: 'TASK_APPROVED',
        data: { status: 'DONE', currentReviewSince: null, completedAt: now },
        now,
      });
    });
  }

  /**
   * TASK_ACCOUNTABLE; REVIEW → IN_PROGRESS với progress mới và lý do. Chỉ reset confirmedAt của các R được chọn,
   * R khác giữ xác nhận; currentInProgressSince mới mở đợt R13 mới.
   */
  returnForRework(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: ReturnTaskRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const state = await this.lockAsAccountable(
        tx,
        taskId,
        actorUserId,
        input.expectedVersion,
      );
      const active = new Set(state.responsible.map((r) => r.id));
      const invalid = input.reworkAssignmentIds.filter((id) => !active.has(id));
      if (invalid.length > 0) {
        const message =
          'reworkAssignmentIds chỉ gồm assignment của R Accepted còn hiệu lực trên task này.';
        throw new ApiException('VALIDATION_ERROR', 400, message, {
          fields: { reworkAssignmentIds: [message] },
          invalidAssignmentIds: invalid,
        });
      }
      const now = this.clock.now();
      await tx.assignment.updateMany({
        where: {
          id: { in: input.reworkAssignmentIds },
          confirmedAt: { not: null },
        },
        data: { confirmedAt: null, version: { increment: 1 }, updatedAt: now },
      });
      return this.transition(tx, access, actorUserId, state, {
        action: 'TASK_RETURNED',
        data: {
          status: 'IN_PROGRESS',
          progress: input.progress,
          currentReviewSince: null,
          currentInProgressSince: now,
        },
        reason: input.reason,
        extra: { reworkAssignmentIds: input.reworkAssignmentIds },
        now,
      });
    });
  }

  /** Người gọi phải là A hiện hành (403 nếu không); task REVIEW; A còn là Manager ACTIVE và thành viên team. */
  private async lockAsAccountable(
    tx: Db,
    taskId: string,
    actorUserId: string,
    expectedVersion: number,
  ) {
    const state = await loadState(tx, taskId);
    if (state.accountableUserId !== actorUserId) throw forbidden();
    assertVersion(state.task, expectedVersion);
    assertStatus(state.task, 'REVIEW', 'Task phải đang REVIEW.');
    await assertAccountableManager(
      tx,
      state.task.workspace_id,
      state.task.team_id,
      actorUserId,
    );
    return state;
  }

  private async transition(
    tx: Db,
    access: WorkspaceAccess,
    actorUserId: string,
    state: WorkflowState,
    change: {
      action: string;
      data: Prisma.TaskUpdateInput;
      reason?: string;
      extra?: Record<string, unknown>;
      now: Date;
    },
  ) {
    const updated = await tx.task.update({
      where: { id: state.task.id },
      data: {
        ...change.data,
        version: { increment: 1 },
        updatedAt: change.now,
      },
      select: TASK_SELECT,
    });
    await this.audit.append(tx, {
      actorUserId,
      objectType: 'TASK',
      objectId: state.task.id,
      action: change.action,
      before: {
        status: state.task.status,
        progress: state.progress,
        version: state.task.version,
      },
      after: {
        status: updated.status,
        progress: updated.progress,
        version: updated.version,
        ...change.extra,
      },
      reason: change.reason ?? null,
      at: change.now,
    });
    return presentTask(tx, updated, access.role, actorUserId, this.risk);
  }
}

async function loadState(tx: Db, taskId: string): Promise<WorkflowState> {
  const task = await lockTask(tx, taskId);
  const row = await tx.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      accountableUserId: true,
      progress: true,
      assignments: {
        where: { status: 'ACCEPTED', endedAt: null },
        select: { id: true, userId: true, confirmedAt: true },
        orderBy: { createdAt: 'asc' },
      },
      _count: { select: { blockers: { where: { status: 'OPEN' } } } },
    },
  });
  return {
    task,
    accountableUserId: row.accountableUserId,
    progress: row.progress,
    responsible: row.assignments,
    openBlockerCount: row._count.blockers,
  };
}

function assertVersion(task: LockedTask, expectedVersion: number): void {
  if (task.version !== expectedVersion) throw versionConflict(task.version);
}

function assertStatus(task: LockedTask, status: string, message: string) {
  if (task.status !== status) {
    throw new ApiException('INVALID_STATE_TRANSITION', 422, message, {
      currentStatus: task.status,
    });
  }
}
