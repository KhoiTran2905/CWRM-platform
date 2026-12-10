import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { isTransactionConflict } from '../common/errors/prisma-errors.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import { pageArgs } from '../common/pagination.dto.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { WorkspaceAccess } from '../workspace/workspace.decorators.js';
import type {
  AssignmentListQuery,
  AssignmentResponseRequest,
  DirectAssignmentCreateRequest,
  MyAssignmentListQuery,
  ReasonVersionRequest,
  TaskRolePatchRequest,
} from './assignment.dto.js';
import type { AssignmentReplacementRequest } from './withdrawal.dto.js';

type Db = Prisma.TransactionClient;

export const ASSIGNMENT_SELECT = {
  id: true,
  taskId: true,
  userId: true,
  assignedByUserId: true,
  status: true,
  source: true,
  openWorkRequestId: true,
  taskRoleId: true,
  replacesAssignmentId: true,
  respondedAt: true,
  responseReason: true,
  endedAt: true,
  endedByUserId: true,
  endedReason: true,
  confirmedAt: true,
  effortEstimateHours: true,
  remainingEffortHours: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  task: { select: { title: true } },
  taskRole: { select: { name: true } },
} as const;

export type AssignmentRow = Prisma.AssignmentGetPayload<{
  select: typeof ASSIGNMENT_SELECT;
}>;

export interface LockedTask {
  id: string;
  team_id: string;
  workspace_id: string;
  status: string;
  assignment_mode: string;
  required_people: number;
  open_work_opened_at: Date | null;
  open_work_closed_at: Date | null;
  version: number;
}

export interface LockedAssignment {
  id: string;
  task_id: string;
  user_id: string;
  status: string;
  source: string;
  task_role_id: string | null;
  replaces_assignment_id: string | null;
  ended_at: Date | null;
  version: number;
}

/** Tham số của AI_ASSIGNMENT_ACCESS (CWRM-46, ai-context.port.ts); chỉ dùng các trường cần để xác định R. */
export interface ResponsibleScope {
  workspaceId: string;
  taskId: string;
  userId: string;
}

@Injectable()
export class AssignmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** SELF: chỉ assignment của chính người gọi, trên mọi task. */
  listMine(userId: string, query: MyAssignmentListQuery) {
    return this.page(
      {
        userId,
        ...(query.workspaceId
          ? { task: { team: { workspaceId: query.workspaceId } } }
          : {}),
      },
      query,
    );
  }

  /** TASK_ACCESS (guard đã kiểm): gồm cả assignment đã kết thúc. */
  listForTask(taskId: string, query: AssignmentListQuery) {
    return this.page({ taskId }, query);
  }

  private async page(
    base: Prisma.AssignmentWhereInput,
    query: AssignmentListQuery,
  ) {
    const where: Prisma.AssignmentWhereInput = {
      ...base,
      ...(query.status ? { status: query.status } : {}),
      ...(query.active === undefined
        ? {}
        : { endedAt: query.active ? null : { not: null } }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.assignment.count({ where }),
      this.prisma.assignment.findMany({
        where,
        select: ASSIGNMENT_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
    ]);
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: rows.map(formatAssignment),
    };
  }

  /**
   * Khóa task trước khi đếm slot, nên hai Manager gửi cùng lúc không vượt requiredPeople.
   * expectedVersion là version của task; tạo thành công tăng version task vì occupiedSlots đổi.
   */
  createDirect(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: DirectAssignmentCreateRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      if (task.version !== input.expectedVersion) {
        throw versionConflict(task.version);
      }
      assertAssignable(task.status);
      if (input.taskRoleId) {
        await assertTaskRole(tx, access.workspaceId, input.taskRoleId);
      }
      await assertActiveTeamMembers(tx, task.team_id, input.userIds);

      const active = await activeAssignments(tx, taskId);
      const taken = new Set(
        active
          .filter((row) => row.status === 'ACCEPTED' || row.source === 'DIRECT')
          .map((row) => row.user_id),
      );
      const conflictingUserIds = input.userIds.filter((id) => taken.has(id));
      if (conflictingUserIds.length > 0) {
        throw new ApiException(
          'UNIQUE_CONFLICT',
          409,
          'Có người đã là R hoặc đang có đề nghị Direct chờ phản hồi trên task này.',
          { conflictingUserIds },
        );
      }
      const occupiedSlots = countOccupied(active);
      if (occupiedSlots + input.userIds.length > task.required_people) {
        throw new ApiException(
          'CAPACITY_EXCEEDED',
          409,
          'Số chỗ đang giữ đã đạt requiredPeople của task.',
          {
            requiredPeople: task.required_people,
            occupiedSlots,
            requested: input.userIds.length,
          },
        );
      }

      const now = this.clock.now();
      const created: AssignmentRow[] = [];
      for (const userId of input.userIds) {
        const row = await tx.assignment.create({
          data: {
            taskId,
            userId,
            assignedByUserId: actorUserId,
            status: 'PENDING_ACCEPTANCE',
            source: 'DIRECT',
            taskRoleId: input.taskRoleId ?? null,
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          select: ASSIGNMENT_SELECT,
        });
        await this.audit.append(tx, {
          actorUserId,
          objectType: 'ASSIGNMENT',
          objectId: row.id,
          action: 'ASSIGNMENT_CREATED',
          after: auditView(row),
          at: now,
        });
        created.push(row);
      }
      await bumpTask(tx, taskId, now);
      return created.map(formatAssignment);
    });
  }

  /**
   * SELF: chỉ người nhận phản hồi đề nghị đang chờ. Accept tạo R nhưng không Start task.
   * Decline (lý do tùy chọn) kết thúc assignment và trả slot. expectedVersion là version của assignment.
   */
  respond(
    assignmentId: string,
    actorUserId: string,
    input: AssignmentResponseRequest,
  ) {
    if (input.response === 'ACCEPTED' && input.reason !== undefined) {
      const message = 'Chỉ gửi reason khi response là DECLINED.';
      throw new ApiException('VALIDATION_ERROR', 400, message, {
        fields: { reason: [message] },
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const { task, assignment } = await lockAssignment(tx, assignmentId);
      if (assignment.user_id !== actorUserId) throw forbidden();
      if (assignment.version !== input.expectedVersion) {
        throw versionConflict(assignment.version);
      }
      assertPending(assignment);
      assertAssignable(task.status);

      const now = this.clock.now();
      let updated: AssignmentRow;
      if (input.response === 'ACCEPTED') {
        // Bị gỡ khỏi team sau khi được mời thì không nhận R được nữa.
        await assertActiveTeamMembers(tx, task.team_id, [actorUserId], true);
        const active = await activeAssignments(tx, task.id);
        // Có thể vừa có replacement chờ vừa được Direct/Open Work cho cùng task: chỉ một lần trở thành R.
        if (
          active.some(
            (row) => row.user_id === actorUserId && row.status === 'ACCEPTED',
          )
        ) {
          throw new ApiException(
            'UNIQUE_CONFLICT',
            409,
            'Bạn đã là R của task này.',
            { conflictingUserIds: [actorUserId] },
          );
        }
        if (assignment.replaces_assignment_id) {
          await this.replaceOld(tx, task, assignment, active, actorUserId, now);
        }
        updated = await tx.assignment.update({
          where: { id: assignmentId },
          data: {
            status: 'ACCEPTED',
            respondedAt: now,
            version: { increment: 1 },
            updatedAt: now,
          },
          select: ASSIGNMENT_SELECT,
        });
        await closeOpenWorkIfFilled(tx, task, now);
      } else {
        updated = await tx.assignment.update({
          where: { id: assignmentId },
          data: {
            status: 'DECLINED',
            respondedAt: now,
            responseReason: input.reason ?? null,
            endedAt: now,
            endedByUserId: actorUserId,
            endedReason: 'DECLINED',
            version: { increment: 1 },
            updatedAt: now,
          },
          select: ASSIGNMENT_SELECT,
        });
      }
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: assignmentId,
        action:
          input.response === 'ACCEPTED'
            ? 'ASSIGNMENT_ACCEPTED'
            : 'ASSIGNMENT_DECLINED',
        before: { status: assignment.status, version: assignment.version },
        after: auditView(updated),
        reason: input.reason ?? null,
        at: now,
      });
      await bumpTask(tx, task.id, now);
      return formatAssignment(updated);
    });
  }

  /**
   * Hủy đề nghị đang chờ (CANCELLED_BY_MANAGER, giữ status PENDING_ACCEPTANCE) hoặc kết thúc R (ENDED_BY_MANAGER).
   * Không kết thúc R cuối khi chưa có R Accepted khác (RESPONSIBILITY_REQUIRED).
   */
  managerEnd(
    assignmentId: string,
    actorUserId: string,
    input: ReasonVersionRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, assignment } = await lockAssignment(tx, assignmentId);
      if (assignment.version !== input.expectedVersion) {
        throw versionConflict(assignment.version);
      }
      assertNotEnded(assignment);
      assertAssignable(task.status);
      if (assignment.status === 'ACCEPTED') {
        await assertOtherResponsible(tx, task.id, assignmentId);
      }

      const now = this.clock.now();
      const endedReason =
        assignment.status === 'ACCEPTED'
          ? 'ENDED_BY_MANAGER'
          : 'CANCELLED_BY_MANAGER';
      const updated = await tx.assignment.update({
        where: { id: assignmentId },
        data: {
          endedAt: now,
          endedByUserId: actorUserId,
          endedReason,
          version: { increment: 1 },
          updatedAt: now,
        },
        select: ASSIGNMENT_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: assignmentId,
        action:
          endedReason === 'ENDED_BY_MANAGER'
            ? 'ASSIGNMENT_ENDED'
            : 'ASSIGNMENT_CANCELLED',
        before: { status: assignment.status, version: assignment.version },
        after: auditView(updated),
        reason: input.reason,
        at: now,
      });
      await settleWithdrawal(tx, this.audit, assignmentId, actorUserId, now);
      await bumpTask(tx, task.id, now);
      return formatAssignment(updated);
    });
  }

  /**
   * Replacement cho một R Accepted: tạo PENDING_ACCEPTANCE với replacesAssignmentId, R cũ giữ hiệu lực tới khi
   * người mới Accept. Pending replacement không chiếm slot; tối đa một replacement chờ mỗi assignment (partial unique).
   * expectedVersion là version của assignment bị thay; tạo thành công tăng version task như mọi lần tạo assignment.
   */
  createReplacement(
    assignmentId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: AssignmentReplacementRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, assignment } = await lockAssignment(tx, assignmentId);
      if (assignment.version !== input.expectedVersion) {
        throw versionConflict(assignment.version);
      }
      assertNotEnded(assignment);
      if (assignment.status !== 'ACCEPTED') {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          422,
          'Chỉ thay được R đang Accepted; đề nghị chờ phản hồi thì hủy và giao lại.',
          { currentStatus: assignment.status },
        );
      }
      assertAssignable(task.status);
      const taskRoleId =
        input.taskRoleId === undefined
          ? assignment.task_role_id
          : input.taskRoleId;
      if (input.taskRoleId) {
        await assertTaskRole(tx, access.workspaceId, input.taskRoleId);
      }
      await assertActiveTeamMembers(tx, task.team_id, [
        input.replacementUserId,
      ]);
      const active = await activeAssignments(tx, task.id);
      if (
        active.some(
          (row) =>
            row.user_id === input.replacementUserId &&
            (row.status === 'ACCEPTED' || row.source === 'DIRECT'),
        )
      ) {
        throw new ApiException(
          'UNIQUE_CONFLICT',
          409,
          'Người thay đã là R hoặc đang có đề nghị Direct chờ phản hồi trên task này.',
          { conflictingUserIds: [input.replacementUserId] },
        );
      }
      if (
        active.some(
          (row) =>
            row.status === 'PENDING_ACCEPTANCE' &&
            row.replaces_assignment_id === assignmentId,
        )
      ) {
        throw new ApiException(
          'UNIQUE_CONFLICT',
          409,
          'Assignment này đã có một replacement đang chờ phản hồi.',
          { replacesAssignmentId: assignmentId },
        );
      }

      const now = this.clock.now();
      const row = await tx.assignment.create({
        data: {
          taskId: task.id,
          userId: input.replacementUserId,
          assignedByUserId: actorUserId,
          status: 'PENDING_ACCEPTANCE',
          source: 'REPLACEMENT',
          replacesAssignmentId: assignmentId,
          taskRoleId,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        select: ASSIGNMENT_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: row.id,
        action: 'ASSIGNMENT_CREATED',
        after: { ...auditView(row), replacesAssignmentId: assignmentId },
        reason: input.reason,
        at: now,
      });
      await bumpTask(tx, task.id, now);
      return formatAssignment(row);
    });
  }

  /**
   * Accept replacement: kết thúc R cũ (REPLACED) trong cùng transaction với việc kích hoạt R mới, nên số R không
   * giảm ở bất kỳ thời điểm commit nào. R cũ đã kết thúc trước đó thì R mới chiếm slot như Accept thường.
   */
  private async replaceOld(
    tx: Db,
    task: LockedTask,
    replacement: LockedAssignment,
    active: ActiveAssignment[],
    actorUserId: string,
    now: Date,
  ) {
    const oldId = replacement.replaces_assignment_id as string;
    const [old] = await tx.$queryRaw<LockedAssignment[]>`
      SELECT id, status::text AS status, ended_at, version
      FROM assignments WHERE id = ${oldId}::uuid FOR UPDATE`;
    if (old.ended_at || old.status !== 'ACCEPTED') {
      const occupiedSlots = countOccupied(active);
      if (occupiedSlots + 1 > task.required_people) {
        throw new ApiException(
          'CAPACITY_EXCEEDED',
          409,
          'R cũ đã kết thúc và task không còn chỗ trống cho replacement.',
          { requiredPeople: task.required_people, occupiedSlots },
        );
      }
      return;
    }
    const ended = await tx.assignment.update({
      where: { id: oldId },
      data: {
        endedAt: now,
        endedByUserId: actorUserId,
        endedReason: 'REPLACED',
        version: { increment: 1 },
        updatedAt: now,
      },
      select: ASSIGNMENT_SELECT,
    });
    await this.audit.append(tx, {
      actorUserId,
      objectType: 'ASSIGNMENT',
      objectId: oldId,
      action: 'ASSIGNMENT_REPLACED',
      before: { status: old.status, version: old.version },
      after: { ...auditView(ended), replacedByAssignmentId: replacement.id },
      at: now,
    });
    await settleWithdrawal(tx, this.audit, oldId, actorUserId, now);
  }

  /** Task Role chỉ là nhãn, không cấp quyền; đổi cần lý do và ghi lịch sử trong audit. No-op giữ version. */
  updateTaskRole(
    assignmentId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: TaskRolePatchRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, assignment } = await lockAssignment(tx, assignmentId);
      if (input.taskRoleId) {
        await assertTaskRole(tx, access.workspaceId, input.taskRoleId);
      }
      if (assignment.version !== input.expectedVersion) {
        throw versionConflict(assignment.version);
      }
      assertNotEnded(assignment);
      assertAssignable(task.status);
      if (assignment.task_role_id === input.taskRoleId) {
        return formatAssignment(
          await tx.assignment.findUniqueOrThrow({
            where: { id: assignmentId },
            select: ASSIGNMENT_SELECT,
          }),
        );
      }

      const now = this.clock.now();
      const updated = await tx.assignment.update({
        where: { id: assignmentId },
        data: {
          taskRoleId: input.taskRoleId,
          version: { increment: 1 },
          updatedAt: now,
        },
        select: ASSIGNMENT_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: assignmentId,
        action: 'ASSIGNMENT_TASK_ROLE_CHANGED',
        before: {
          taskRoleId: assignment.task_role_id,
          version: assignment.version,
        },
        after: { taskRoleId: updated.taskRoleId, version: updated.version },
        reason: input.reason,
        at: now,
      });
      return formatAssignment(updated);
    });
  }

  /**
   * Adapter cho AI_ASSIGNMENT_ACCESS của CWRM-46: true chỉ khi người gọi có assignment ACCEPTED chưa kết thúc
   * trên task thuộc workspace. Giữ FOR SHARE trên dòng assignment tới khi commit, nên managerEnd/replacement
   * (khóa FOR UPDATE) phải chờ lượt AI xong.
   */
  async isActiveResponsible(tx: Db, scope: ResponsibleScope): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT a.id FROM assignments a
      JOIN tasks t ON t.id = a.task_id
      JOIN teams tm ON tm.id = t.team_id
      WHERE a.task_id = ${scope.taskId}::uuid AND a.user_id = ${scope.userId}::uuid
        AND tm.workspace_id = ${scope.workspaceId}::uuid
        AND a.status = 'ACCEPTED' AND a.ended_at IS NULL
      FOR SHARE OF a`;
    return rows.length > 0;
  }
}

export async function lockTask(tx: Db, taskId: string): Promise<LockedTask> {
  const [row] = await tx.$queryRaw<LockedTask[]>`
    SELECT t.id, t.team_id, tm.workspace_id, t.status::text AS status,
      t.assignment_mode::text AS assignment_mode, t.required_people,
      t.open_work_opened_at, t.open_work_closed_at, t.version
    FROM tasks t JOIN teams tm ON tm.id = t.team_id
    WHERE t.id = ${taskId}::uuid FOR UPDATE OF t`;
  if (!row) {
    throw new ApiException(
      'NOT_FOUND',
      404,
      'Không tìm thấy task được yêu cầu.',
    );
  }
  return row;
}

/** Thứ tự khóa task → assignment, giống createDirect, để không deadlock. taskId của assignment không đổi. */
export async function lockAssignment(tx: Db, assignmentId: string) {
  const ref = await tx.assignment.findUnique({
    where: { id: assignmentId },
    select: { taskId: true },
  });
  if (!ref) throw assignmentNotFound();
  const task = await lockTask(tx, ref.taskId);
  const [assignment] = await tx.$queryRaw<LockedAssignment[]>`
    SELECT id, task_id, user_id, status::text AS status, source::text AS source, task_role_id,
      replaces_assignment_id, ended_at, version
    FROM assignments WHERE id = ${assignmentId}::uuid FOR UPDATE`;
  if (!assignment) throw assignmentNotFound();
  return { task, assignment };
}

interface ActiveAssignment {
  id: string;
  user_id: string;
  status: string;
  source: string;
  replaces_assignment_id: string | null;
}

export async function activeAssignments(tx: Db, taskId: string) {
  return tx.$queryRaw<ActiveAssignment[]>`
    SELECT id, user_id, status::text AS status, source::text AS source, replaces_assignment_id
    FROM assignments WHERE task_id = ${taskId}::uuid AND ended_at IS NULL`;
}

/** Phạm vi một người rời đi: cả workspace, hoặc chỉ một team trong workspace. */
export interface LeaveScope {
  workspaceId: string;
  userId: string;
  teamId?: string;
}

interface LeavingAssignment {
  id: string;
  task_id: string;
  status: string;
  task_status: string;
  version: number;
}

async function leavingAssignments(tx: Db, scope: LeaveScope) {
  return tx.$queryRaw<LeavingAssignment[]>`
    SELECT a.id, a.task_id, a.status::text AS status, t.status::text AS task_status, a.version
    FROM assignments a
    JOIN tasks t ON t.id = a.task_id
    JOIN teams tm ON tm.id = t.team_id
    WHERE a.user_id = ${scope.userId}::uuid AND a.ended_at IS NULL AND t.status <> 'DONE'
      AND tm.workspace_id = ${scope.workspaceId}::uuid
      AND (${scope.teamId ?? null}::uuid IS NULL OR t.team_id = ${scope.teamId ?? null}::uuid)
    ORDER BY a.id`;
}

/**
 * Bước 1 của guard R khi rời team/workspace (C49-RV01): khóa các task người đó đang có assignment, theo thứ tự id,
 * TRƯỚC khi khóa membership. Thao tác assignment khóa task rồi mới khóa membership FOR SHARE, nên giữ cùng thứ tự
 * để không deadlock; sau khi khóa membership, không ai giao thêm được cho người này.
 */
export async function lockLeavingTasks(
  tx: Db,
  scope: LeaveScope,
): Promise<string[]> {
  const taskIds = [
    ...new Set((await leavingAssignments(tx, scope)).map((row) => row.task_id)),
  ].sort();
  if (taskIds.length > 0) {
    await tx.$queryRaw`
      SELECT id FROM tasks WHERE id = ANY(${taskIds}::uuid[]) ORDER BY id FOR UPDATE`;
  }
  return taskIds;
}

/** Tập task đổi giữa bước 1 và bước 2; withLeaveRetry chạy lại cả transaction. */
class LeaveTasksChanged extends Error {}

const LEAVE_ATTEMPTS = 3;

/**
 * C49-RV01.1: chạy lại transaction gỡ/vô hiệu hóa membership khi tập task đổi giữa chừng, hoặc khi Postgres báo
 * deadlock/write conflict (P2034). Hết lượt thì trả 409 để client thử lại, không để lỗi 500 hay dữ liệu dở dang.
 */
export async function withLeaveRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const retryable =
        error instanceof LeaveTasksChanged || isTransactionConflict(error);
      if (!retryable) throw error;
      if (attempt >= LEAVE_ATTEMPTS) {
        throw new ApiException(
          'VERSION_CONFLICT',
          409,
          'Assignment của thành viên vừa thay đổi; hãy tải lại và thử lại.',
        );
      }
    }
  }
}

/**
 * Bước 2, gọi sau khi đã khóa membership: không để task chưa DONE mất R Accepted cuối (422 RESPONSIBILITY_REQUIRED
 * kèm lastResponsibleTaskIds), không đổi assignment của task REVIEW. Qua guard thì kết thúc assignment còn hiệu lực
 * của người rời (R → ENDED_BY_MANAGER, đề nghị chờ → CANCELLED_BY_MANAGER), giữ lịch sử và audit.
 */
export async function releaseLeavingAssignments(
  tx: Db,
  audit: AuditService,
  scope: LeaveScope,
  lockedTaskIds: string[],
  actorUserId: string,
  reason: string,
  now: Date,
) {
  const rows = await leavingAssignments(tx, scope);
  // C49-RV01.1: assignment commit giữa bước 1 và lúc khóa membership nằm trên task chưa khóa. Khóa muộn sẽ ngược thứ tự
  // task → membership và có thể deadlock, nên hủy transaction để withLeaveRetry chạy lại từ bước 1 (lần sau đã khóa).
  const locked = new Set(lockedTaskIds);
  if (rows.some((row) => !locked.has(row.task_id))) {
    throw new LeaveTasksChanged();
  }
  if (rows.length === 0) return;
  const inReview = [
    ...new Set(
      rows
        .filter((row) => row.task_status === 'REVIEW')
        .map((row) => row.task_id),
    ),
  ];
  if (inReview.length > 0) {
    throw new ApiException(
      'ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW',
      422,
      'Thành viên đang có assignment ở task đang REVIEW; hãy chờ review xong.',
      { taskIds: inReview.sort() },
    );
  }
  const lastResponsibleTaskIds: string[] = [];
  for (const row of rows.filter((r) => r.status === 'ACCEPTED')) {
    const others = (await activeAssignments(tx, row.task_id)).some(
      (a) => a.status === 'ACCEPTED' && a.id !== row.id,
    );
    if (!others) lastResponsibleTaskIds.push(row.task_id);
  }
  if (lastResponsibleTaskIds.length > 0) {
    throw new ApiException(
      'RESPONSIBILITY_REQUIRED',
      422,
      'Thành viên đang là R Accepted cuối của task chưa hoàn thành; hãy dùng replacement trước.',
      { lastResponsibleTaskIds: lastResponsibleTaskIds.sort() },
    );
  }
  for (const row of rows) {
    const endedReason =
      row.status === 'ACCEPTED' ? 'ENDED_BY_MANAGER' : 'CANCELLED_BY_MANAGER';
    const ended = await tx.assignment.update({
      where: { id: row.id },
      data: {
        endedAt: now,
        endedByUserId: actorUserId,
        endedReason,
        version: { increment: 1 },
        updatedAt: now,
      },
      select: ASSIGNMENT_SELECT,
    });
    await audit.append(tx, {
      actorUserId,
      objectType: 'ASSIGNMENT',
      objectId: row.id,
      action:
        endedReason === 'ENDED_BY_MANAGER'
          ? 'ASSIGNMENT_ENDED'
          : 'ASSIGNMENT_CANCELLED',
      before: { status: row.status, version: row.version },
      after: auditView(ended),
      reason,
      at: now,
    });
    await settleWithdrawal(tx, audit, row.id, actorUserId, now);
  }
  for (const taskId of new Set(rows.map((row) => row.task_id))) {
    await bumpTask(tx, taskId, now);
  }
}

/** Không kết thúc R cuối khi task chưa có R Accepted khác; người dùng phải đi qua replacement. */
export async function assertOtherResponsible(
  tx: Db,
  taskId: string,
  assignmentId: string,
) {
  const other = (await activeAssignments(tx, taskId)).some(
    (row) => row.status === 'ACCEPTED' && row.id !== assignmentId,
  );
  if (!other) {
    throw new ApiException(
      'RESPONSIBILITY_REQUIRED',
      422,
      'Không kết thúc được R cuối khi task chưa có R Accepted khác; hãy dùng replacement.',
    );
  }
}

/**
 * R kết thúc bằng đường khác (Manager kết thúc, replacement) thì yêu cầu rút việc PENDING của R đó coi như đã được
 * đáp ứng: chuyển APPROVED với người và thời điểm của thao tác kết thúc, ghi audit.
 */
export async function settleWithdrawal(
  tx: Db,
  audit: AuditService,
  assignmentId: string,
  actorUserId: string,
  now: Date,
) {
  const pending = await tx.withdrawalRequest.findFirst({
    where: { assignmentId, status: 'PENDING' },
    select: { id: true, version: true },
  });
  if (!pending) return;
  const decisionReason = 'Assignment đã kết thúc.';
  await tx.withdrawalRequest.update({
    where: { id: pending.id },
    data: {
      status: 'APPROVED',
      decidedByUserId: actorUserId,
      decidedAt: now,
      decisionReason,
      version: { increment: 1 },
      updatedAt: now,
    },
  });
  await audit.append(tx, {
    actorUserId,
    objectType: 'WITHDRAWAL_REQUEST',
    objectId: pending.id,
    action: 'WITHDRAWAL_APPROVED',
    before: { status: 'PENDING', version: pending.version },
    after: { status: 'APPROVED', version: pending.version + 1 },
    reason: decisionReason,
    at: now,
  });
}

/** occupiedSlots = R Accepted hiệu lực + Direct Pending; request Open Work và replacement Pending không tính. */
export function countOccupied(
  rows: ReadonlyArray<{ status: string; source: string }>,
): number {
  return rows.filter(
    (row) =>
      row.status === 'ACCEPTED' ||
      (row.status === 'PENDING_ACCEPTANCE' && row.source === 'DIRECT'),
  ).length;
}

/** Đủ R Accepted thì Open Work đang mở đóng chính thức FILLED và reject mọi request Pending cùng transaction. */
export async function closeOpenWorkIfFilled(
  tx: Db,
  task: LockedTask,
  now: Date,
) {
  if (!task.open_work_opened_at || task.open_work_closed_at) return;
  const accepted = (await activeAssignments(tx, task.id)).filter(
    (row) => row.status === 'ACCEPTED',
  ).length;
  if (accepted < task.required_people) return;
  await closeOpenWork(tx, task.id, 'FILLED', null, now);
}

/**
 * Đóng chính thức Open Work và reject request Pending với cùng mã lý do (FILLED do hệ thống, MANAGER_CLOSED do Manager).
 * Trả số request bị reject.
 */
export async function closeOpenWork(
  tx: Db,
  taskId: string,
  reason: 'FILLED' | 'MANAGER_CLOSED',
  actorUserId: string | null,
  now: Date,
): Promise<number> {
  await tx.task.update({
    where: { id: taskId },
    data: { openWorkClosedAt: now, openWorkClosedReason: reason },
  });
  const rejected = await tx.openWorkRequest.updateMany({
    where: { taskId, status: 'PENDING' },
    data: {
      status: 'REJECTED',
      decisionReasonCode: reason,
      decisionReason:
        reason === 'FILLED' ? 'Đã đủ người' : 'Manager đóng đăng ký',
      decidedByUserId: actorUserId,
      decidedAt: now,
    },
  });
  return rejected.count;
}

export async function bumpTask(tx: Db, taskId: string, now: Date) {
  await tx.task.update({
    where: { id: taskId },
    data: { version: { increment: 1 }, updatedAt: now },
  });
}

/** Thêm/đổi/kết thúc assignment chỉ khi task TO_DO/IN_PROGRESS/BLOCKED. */
export function assertAssignable(status: string): void {
  if (status === 'REVIEW') {
    throw new ApiException(
      'ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW',
      422,
      'Task đang REVIEW nên không thay đổi assignment được.',
      { currentStatus: status },
    );
  }
  if (status === 'DONE') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Task đã DONE nên không thay đổi assignment được.',
      { currentStatus: status },
    );
  }
}

function assertNotEnded(assignment: LockedAssignment): void {
  if (assignment.ended_at) {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Assignment đã kết thúc.',
      { currentStatus: assignment.status },
    );
  }
}

function assertPending(assignment: LockedAssignment): void {
  assertNotEnded(assignment);
  if (assignment.status !== 'PENDING_ACCEPTANCE') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Assignment không còn chờ phản hồi.',
      { currentStatus: assignment.status },
    );
  }
}

export async function assertTaskRole(
  tx: Db,
  workspaceId: string,
  roleId: string,
) {
  const role = await tx.role.findFirst({
    where: { id: roleId, workspaceId },
    select: { id: true },
  });
  if (!role) {
    const message = 'Task Role không thuộc workspace.';
    throw new ApiException('VALIDATION_ERROR', 400, message, {
      fields: { taskRoleId: [message] },
    });
  }
}

/**
 * Người nhận phải là thành viên ACTIVE của team và của workspace. Khóa FOR SHARE để request gỡ khỏi team
 * (khóa FOR UPDATE ở TeamService/MemberService) chờ transaction này. selfCheck: người gọi tự kiểm mình, trả 403.
 */
export async function assertActiveTeamMembers(
  tx: Db,
  teamId: string,
  userIds: string[],
  selfCheck = false,
) {
  const rows = await tx.$queryRaw<Array<{ user_id: string }>>`
    SELECT tmb.user_id FROM team_memberships tmb
    JOIN teams t ON t.id = tmb.team_id
    JOIN workspace_memberships wm ON wm.workspace_id = t.workspace_id AND wm.user_id = tmb.user_id
    WHERE tmb.team_id = ${teamId}::uuid AND tmb.user_id = ANY(${[...userIds].sort()}::uuid[])
      AND tmb.status = 'ACTIVE' AND wm.status = 'ACTIVE'
    ORDER BY tmb.user_id FOR SHARE OF tmb, wm`;
  const found = new Set(rows.map((row) => row.user_id));
  const invalidUserIds = userIds.filter((id) => !found.has(id));
  if (invalidUserIds.length === 0) return;
  if (selfCheck) throw forbidden();
  const message = 'Người được giao phải là thành viên ACTIVE của team.';
  throw new ApiException('VALIDATION_ERROR', 400, message, {
    fields: { userIds: [message] },
    invalidUserIds,
  });
}

export function forbidden(): ApiException {
  return new ApiException(
    'FORBIDDEN',
    403,
    'Bạn không có quyền thực hiện thao tác này.',
  );
}

function assignmentNotFound(): ApiException {
  return new ApiException(
    'NOT_FOUND',
    404,
    'Không tìm thấy assignment được yêu cầu.',
  );
}

export function toNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

function auditView(row: AssignmentRow): Record<string, unknown> {
  return {
    taskId: row.taskId,
    userId: row.userId,
    status: row.status,
    source: row.source,
    taskRoleId: row.taskRoleId,
    endedReason: row.endedReason,
    version: row.version,
  };
}

/** Assignment theo schema của contract. */
export function formatAssignment(row: AssignmentRow) {
  return {
    id: row.id,
    taskId: row.taskId,
    taskTitle: row.task.title,
    userId: row.userId,
    assignedByUserId: row.assignedByUserId,
    status: row.status,
    source: row.source,
    openWorkRequestId: row.openWorkRequestId,
    taskRoleId: row.taskRoleId,
    taskRoleName: row.taskRole?.name ?? null,
    replacesAssignmentId: row.replacesAssignmentId,
    respondedAt: row.respondedAt?.toISOString() ?? null,
    responseReason: row.responseReason,
    endedAt: row.endedAt?.toISOString() ?? null,
    endedByUserId: row.endedByUserId,
    endedReason: row.endedReason,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    effortEstimateHours: toNumber(row.effortEstimateHours),
    remainingEffortHours: toNumber(row.remainingEffortHours),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
