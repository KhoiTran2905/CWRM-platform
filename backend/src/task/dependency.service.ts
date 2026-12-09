import { Injectable } from '@nestjs/common';
import { bumpTask, lockTask } from '../assignment/assignment.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { isUniqueViolation } from '../common/errors/prisma-errors.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import { pageArgs, type PageQuery } from '../common/pagination.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { WorkspaceAccess } from '../workspace/workspace.decorators.js';
import type {
  DependencyCreateRequest,
  ReasonRequest,
} from '../progress/progress.dto.js';

/**
 * Dependency Finish-to-Start (WP-036, S09). Predecessor được khác team nhưng phải cùng workspace; successor chỉ sửa
 * khi còn TO_DO. Thêm cạnh giữ advisory lock theo workspace để hai request ngược chiều không cùng lọt qua kiểm vòng.
 */
@Injectable()
export class DependencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Cạnh mà task là predecessor hoặc successor. */
  async list(taskId: string, query: PageQuery) {
    const where = {
      OR: [{ predecessorTaskId: taskId }, { successorTaskId: taskId }],
    };
    const [total, rows] = await Promise.all([
      this.prisma.taskDependency.count({ where }),
      this.prisma.taskDependency.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
    ]);
    return {
      items: rows.map(formatDependency),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** WORKSPACE_MANAGER; taskId là successor, expectedVersion là version của successor. */
  add(
    successorTaskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: DependencyCreateRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${access.workspaceId}, 0))`;
      const task = await lockTask(tx, successorTaskId);
      if (task.version !== input.expectedVersion) {
        throw versionConflict(task.version);
      }
      assertSuccessorEditable(task.status);
      const predecessorTaskId = input.predecessorTaskId;
      if (predecessorTaskId === successorTaskId) {
        throw cycle([successorTaskId, successorTaskId]);
      }
      const predecessor = await tx.task.findUnique({
        where: { id: predecessorTaskId },
        select: { team: { select: { workspaceId: true } } },
      });
      if (!predecessor) {
        const message = 'predecessorTaskId không trỏ tới task nào.';
        throw new ApiException('VALIDATION_ERROR', 400, message, {
          fields: { predecessorTaskId: [message] },
        });
      }
      if (predecessor.team.workspaceId !== task.workspace_id) {
        throw new ApiException(
          'CROSS_WORKSPACE_DEPENDENCY',
          422,
          'Predecessor phải cùng workspace với task.',
        );
      }
      // Vòng xảy ra khi predecessor đã nằm sau successor (successor → … → predecessor).
      const [reach] = await tx.$queryRaw<Array<{ found: boolean }>>`
        WITH RECURSIVE d(id) AS (
          SELECT successor_task_id FROM task_dependencies WHERE predecessor_task_id = ${successorTaskId}::uuid
          UNION
          SELECT td.successor_task_id FROM d JOIN task_dependencies td ON td.predecessor_task_id = d.id
        )
        SELECT EXISTS (SELECT 1 FROM d WHERE id = ${predecessorTaskId}::uuid) AS found`;
      if (reach?.found) throw cycle([predecessorTaskId, successorTaskId]);
      const now = this.clock.now();
      let row;
      try {
        row = await tx.taskDependency.create({
          data: {
            predecessorTaskId,
            successorTaskId,
            createdByUserId: actorUserId,
            createdAt: now,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiException(
            'UNIQUE_CONFLICT',
            409,
            'Dependency này đã tồn tại.',
          );
        }
        throw error;
      }
      await bumpTask(tx, successorTaskId, now);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK_DEPENDENCY',
        objectId: row.id,
        action: 'TASK_DEPENDENCY_ADDED',
        after: {
          predecessorTaskId,
          successorTaskId,
          successorVersion: task.version + 1,
        },
        at: now,
      });
      return formatDependency(row);
    });
  }

  /** WORKSPACE_MANAGER; successor còn TO_DO; lý do lưu audit; tăng version successor. */
  remove(dependencyId: string, actorUserId: string, input: ReasonRequest) {
    return this.prisma.$transaction(async (tx) => {
      const ref = await tx.taskDependency.findUnique({
        where: { id: dependencyId },
        select: { successorTaskId: true },
      });
      if (!ref) throw notFound();
      const task = await lockTask(tx, ref.successorTaskId);
      const row = await tx.taskDependency.findUnique({
        where: { id: dependencyId },
      });
      if (!row) throw notFound();
      assertSuccessorEditable(task.status);
      const now = this.clock.now();
      await tx.taskDependency.delete({ where: { id: dependencyId } });
      await bumpTask(tx, task.id, now);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK_DEPENDENCY',
        objectId: dependencyId,
        action: 'TASK_DEPENDENCY_REMOVED',
        before: {
          predecessorTaskId: row.predecessorTaskId,
          successorTaskId: row.successorTaskId,
          successorVersion: task.version,
        },
        after: { successorVersion: task.version + 1 },
        reason: input.reason,
        at: now,
      });
    });
  }
}

function assertSuccessorEditable(status: string): void {
  if (status !== 'TO_DO') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Chỉ thêm hoặc gỡ dependency khi task successor còn TO_DO.',
      { currentStatus: status },
    );
  }
}

function cycle(taskIds: string[]): ApiException {
  return new ApiException(
    'DEPENDENCY_CYCLE',
    422,
    'Dependency này tạo chu trình.',
    { taskIds },
  );
}

function notFound(): ApiException {
  return new ApiException(
    'NOT_FOUND',
    404,
    'Không tìm thấy dependency được yêu cầu.',
  );
}

function formatDependency(row: {
  id: string;
  predecessorTaskId: string;
  successorTaskId: string;
}) {
  return {
    id: row.id,
    predecessorTaskId: row.predecessorTaskId,
    successorTaskId: row.successorTaskId,
    dependencyType: 'FINISH_TO_START' as const,
  };
}
