import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import { pageArgs, type PageQuery } from '../common/pagination.dto.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { presentTask, TASK_SELECT } from '../task/task.service.js';
import { TaskRiskReader } from '../task/task-risk.reader.js';
import type { WorkspaceAccess } from '../workspace/workspace.decorators.js';
import {
  activeAssignments,
  ASSIGNMENT_SELECT,
  assertActiveTeamMembers,
  assertAssignable,
  assertTaskRole,
  bumpTask,
  closeOpenWork,
  closeOpenWorkIfFilled,
  countOccupied,
  forbidden,
  formatAssignment,
  lockTask,
  type LockedTask,
} from './assignment.service.js';
import type {
  MyRequestListQuery,
  OpenWorkApprovalRequest,
  OpenWorkRequestCreate,
  RejectRequest,
  VersionActionRequest,
  WorkspaceRequestListQuery,
} from './open-work.dto.js';

type Db = Prisma.TransactionClient;

const REQUEST_SELECT = {
  id: true,
  taskId: true,
  requesterUserId: true,
  status: true,
  reason: true,
  decisionReasonCode: true,
  decisionReason: true,
  decidedByUserId: true,
  decidedAt: true,
  withdrawnAt: true,
  createdAt: true,
  task: { select: { title: true } },
} as const;

type RequestRow = Prisma.OpenWorkRequestGetPayload<{
  select: typeof REQUEST_SELECT;
}>;

type BlockedReason =
  | 'ALREADY_RESPONSIBLE'
  | 'DUPLICATE_PENDING'
  | 'TEMPORARILY_FULL'
  | 'CLOSED'
  | 'NOT_OPENED'
  | 'TASK_STATUS_NOT_ALLOWED';

interface LockedRequest {
  id: string;
  task_id: string;
  requester_user_id: string;
  status: string;
}

@Injectable()
export class OpenWorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly risk: TaskRiskReader,
  ) {}

  /** Mở (hoặc mở lại sau khi Manager đóng) khi task OPEN_WORK, còn thiếu R và ở TO_DO/IN_PROGRESS. */
  open(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: VersionActionRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      if (task.version !== input.expectedVersion) {
        throw versionConflict(task.version);
      }
      const accepted = (await activeAssignments(tx, taskId)).filter(
        (row) => row.status === 'ACCEPTED',
      ).length;
      const state = openState(task);
      if (
        task.assignment_mode !== 'OPEN_WORK' ||
        !['TO_DO', 'IN_PROGRESS'].includes(task.status) ||
        state === 'OPEN' ||
        accepted >= task.required_people
      ) {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          422,
          'Chỉ mở được Open Work cho task OPEN_WORK ở TO_DO/IN_PROGRESS, chưa mở và còn thiếu R.',
          {
            assignmentMode: task.assignment_mode,
            currentStatus: task.status,
            openWorkState: state,
            acceptedCount: accepted,
            requiredPeople: task.required_people,
          },
        );
      }
      const now = this.clock.now();
      await tx.task.update({
        where: { id: taskId },
        data: {
          openWorkOpenedAt: now,
          openWorkClosedAt: null,
          openWorkClosedReason: null,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'OPEN_WORK_OPENED',
        before: { openWorkState: state, version: task.version },
        after: { openWorkState: 'OPEN', version: task.version + 1 },
        at: now,
      });
      return this.task(tx, taskId, access, actorUserId);
    });
  }

  /** Manager đóng chính thức (MANAGER_CLOSED) và reject mọi request Pending cùng transaction. */
  close(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: VersionActionRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      if (task.version !== input.expectedVersion) {
        throw versionConflict(task.version);
      }
      if (openState(task) !== 'OPEN') {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          422,
          'Open Work chưa mở hoặc đã đóng.',
          { openWorkState: openState(task) },
        );
      }
      const now = this.clock.now();
      const rejected = await closeOpenWork(
        tx,
        taskId,
        'MANAGER_CLOSED',
        actorUserId,
        now,
      );
      await bumpTask(tx, taskId, now);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'OPEN_WORK_CLOSED',
        before: { openWorkState: 'OPEN', version: task.version },
        after: {
          openWorkState: 'CLOSED',
          closedReason: 'MANAGER_CLOSED',
          rejectedRequestCount: rejected,
          version: task.version + 1,
        },
        at: now,
      });
      return this.task(tx, taskId, access, actorUserId);
    });
  }

  /** Role/Skill chỉ để tham khảo mức phù hợp, không quyết định canApply. */
  async eligibility(taskId: string, access: WorkspaceAccess, userId: string) {
    const task = await this.prisma.task.findUniqueOrThrow({
      where: { id: taskId },
      select: {
        teamId: true,
        status: true,
        assignmentMode: true,
        requiredPeople: true,
        openWorkOpenedAt: true,
        openWorkClosedAt: true,
        version: true,
        roleRequirements: { select: { roleId: true } },
        skillRequirements: { select: { skillId: true } },
      },
    });
    // Chỉ đọc để hiển thị; apply sẽ khóa task và kiểm lại.
    const snapshot: LockedTask = {
      id: taskId,
      team_id: task.teamId,
      workspace_id: access.workspaceId,
      status: task.status,
      assignment_mode: task.assignmentMode,
      required_people: task.requiredPeople,
      open_work_opened_at: task.openWorkOpenedAt,
      open_work_closed_at: task.openWorkClosedAt,
      version: task.version,
    };
    const [membership, skills] = await Promise.all([
      this.prisma.teamMembership.findUnique({
        where: { teamId_userId: { teamId: task.teamId, userId } },
        select: { status: true, mainRoleId: true },
      }),
      this.prisma.memberSkill.findMany({
        where: { workspaceId: access.workspaceId, userId },
        select: { skillId: true },
      }),
    ]);
    const blockedReason =
      membership?.status === 'ACTIVE'
        ? await this.blockedReason(this.prisma, snapshot, userId)
        : null;
    const roleIds = task.roleRequirements.map((r) => r.roleId).sort();
    const skillIds = task.skillRequirements.map((r) => r.skillId).sort();
    const mySkills = new Set(skills.map((s) => s.skillId));
    return {
      // Người ngoài team không Apply được nhưng contract không có blockedReason riêng cho trường hợp này.
      canApply: membership?.status === 'ACTIVE' && blockedReason === null,
      blockedReason,
      matchedRoleIds: roleIds.filter((id) => id === membership?.mainRoleId),
      missingRoleIds: roleIds.filter((id) => id !== membership?.mainRoleId),
      matchedSkillIds: skillIds.filter((id) => mySkills.has(id)),
      missingSkillIds: skillIds.filter((id) => !mySkills.has(id)),
    };
  }

  private async blockedReason(
    db: Db,
    task: LockedTask,
    userId: string,
  ): Promise<BlockedReason | null> {
    if (!['TO_DO', 'IN_PROGRESS'].includes(task.status)) {
      return 'TASK_STATUS_NOT_ALLOWED';
    }
    const state = openState(task);
    if (state !== 'OPEN') return state;
    const active = await activeAssignments(db, task.id);
    if (active.some((a) => a.user_id === userId && a.status === 'ACCEPTED')) {
      return 'ALREADY_RESPONSIBLE';
    }
    const pending = await db.openWorkRequest.count({
      where: { taskId: task.id, requesterUserId: userId, status: 'PENDING' },
    });
    if (pending > 0) return 'DUPLICATE_PENDING';
    if (countOccupied(active) >= task.required_people) {
      return 'TEMPORARILY_FULL';
    }
    return null;
  }

  /**
   * SELF: thành viên ACTIVE của team gửi request; Role/Skill không chặn. Pending không giữ slot nên không tăng
   * version task. Khóa task để không chen giữa lúc Manager đóng/duyệt.
   */
  apply(taskId: string, actorUserId: string, input: OpenWorkRequestCreate) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      await assertActiveTeamMembers(tx, task.team_id, [actorUserId], true);
      if (task.version !== input.expectedVersion) {
        throw versionConflict(task.version);
      }
      const blocked = await this.blockedReason(tx, task, actorUserId);
      if (blocked) throw applyError(blocked);

      const now = this.clock.now();
      const row = await tx.openWorkRequest.create({
        data: {
          taskId,
          requesterUserId: actorUserId,
          status: 'PENDING',
          reason: input.reason ? input.reason : null,
          createdAt: now,
        },
        select: REQUEST_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'OPEN_WORK_REQUEST',
        objectId: row.id,
        action: 'OPEN_WORK_REQUESTED',
        after: { taskId, status: 'PENDING' },
        reason: row.reason,
        at: now,
      });
      return formatRequest(row);
    });
  }

  withdraw(requestId: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { request } = await lockRequest(tx, requestId);
      if (request.requester_user_id !== actorUserId) throw forbidden();
      assertPending(request);
      const now = this.clock.now();
      const row = await tx.openWorkRequest.update({
        where: { id: requestId },
        data: { status: 'WITHDRAWN', withdrawnAt: now },
        select: REQUEST_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'OPEN_WORK_REQUEST',
        objectId: requestId,
        action: 'OPEN_WORK_REQUEST_WITHDRAWN',
        before: { status: 'PENDING' },
        after: { status: 'WITHDRAWN' },
        at: now,
      });
      return formatRequest(row);
    });
  }

  /**
   * Khóa task, kiểm lại team ACTIVE và slot, tạo assignment ACCEPTED (không cần Accept lần hai).
   * Đủ acceptedCount thì đóng FILLED và reject Pending còn lại cùng transaction.
   */
  approve(
    requestId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: OpenWorkApprovalRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, request } = await lockRequest(tx, requestId);
      if (input.taskRoleId) {
        await assertTaskRole(tx, access.workspaceId, input.taskRoleId);
      }
      if (task.version !== input.expectedVersion) {
        throw versionConflict(task.version);
      }
      assertPending(request);
      assertAssignable(task.status);
      await assertActiveTeamMembers(tx, task.team_id, [
        request.requester_user_id,
      ]);
      const active = await activeAssignments(tx, task.id);
      if (
        active.some(
          (a) =>
            a.user_id === request.requester_user_id &&
            (a.status === 'ACCEPTED' || a.source === 'DIRECT'),
        )
      ) {
        throw new ApiException(
          'UNIQUE_CONFLICT',
          409,
          'Người gửi đã là R hoặc đang có đề nghị Direct trên task này.',
          { conflictingUserIds: [request.requester_user_id] },
        );
      }
      const occupiedSlots = countOccupied(active);
      if (occupiedSlots >= task.required_people) {
        throw new ApiException(
          'CAPACITY_EXCEEDED',
          409,
          'Số chỗ đang giữ đã đạt requiredPeople của task.',
          { requiredPeople: task.required_people, occupiedSlots },
        );
      }

      const now = this.clock.now();
      const approved = await tx.openWorkRequest.update({
        where: { id: requestId },
        data: {
          status: 'APPROVED',
          decidedByUserId: actorUserId,
          decidedAt: now,
        },
        select: REQUEST_SELECT,
      });
      const assignment = await tx.assignment.create({
        data: {
          taskId: task.id,
          userId: request.requester_user_id,
          assignedByUserId: actorUserId,
          status: 'ACCEPTED',
          source: 'OPEN_WORK',
          openWorkRequestId: requestId,
          taskRoleId: input.taskRoleId ?? null,
          respondedAt: now,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        select: ASSIGNMENT_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'OPEN_WORK_REQUEST',
        objectId: requestId,
        action: 'OPEN_WORK_REQUEST_APPROVED',
        before: { status: 'PENDING' },
        after: { status: 'APPROVED', assignmentId: assignment.id },
        at: now,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: assignment.id,
        action: 'ASSIGNMENT_CREATED',
        after: {
          taskId: task.id,
          userId: assignment.userId,
          status: 'ACCEPTED',
          source: 'OPEN_WORK',
          taskRoleId: assignment.taskRoleId,
          version: 1,
        },
        at: now,
      });
      await closeOpenWorkIfFilled(tx, task, now);
      await bumpTask(tx, task.id, now);
      return {
        request: formatRequest(approved),
        assignment: formatAssignment(assignment),
      };
    });
  }

  reject(requestId: string, actorUserId: string, input: RejectRequest) {
    return this.prisma.$transaction(async (tx) => {
      const { request } = await lockRequest(tx, requestId);
      assertPending(request);
      const now = this.clock.now();
      const row = await tx.openWorkRequest.update({
        where: { id: requestId },
        data: {
          status: 'REJECTED',
          decisionReasonCode: 'MANAGER_REJECTED',
          decisionReason: input.reason,
          decidedByUserId: actorUserId,
          decidedAt: now,
        },
        select: REQUEST_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'OPEN_WORK_REQUEST',
        objectId: requestId,
        action: 'OPEN_WORK_REQUEST_REJECTED',
        before: { status: 'PENDING' },
        after: { status: 'REJECTED', decisionReasonCode: 'MANAGER_REJECTED' },
        reason: input.reason,
        at: now,
      });
      return formatRequest(row);
    });
  }

  /** TASK_ACCESS: Manager xem mọi request của task, Member chỉ request của chính mình. */
  listForTask(
    taskId: string,
    access: WorkspaceAccess,
    userId: string,
    query: PageQuery,
  ) {
    return this.page(
      {
        taskId,
        ...(access.role === 'MANAGER' ? {} : { requesterUserId: userId }),
      },
      query,
    );
  }

  listMine(userId: string, query: MyRequestListQuery) {
    return this.page(
      {
        requesterUserId: userId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.taskId ? { taskId: query.taskId } : {}),
        ...(query.workspaceId
          ? { task: { team: { workspaceId: query.workspaceId } } }
          : {}),
      },
      query,
    );
  }

  listForWorkspace(workspaceId: string, query: WorkspaceRequestListQuery) {
    return this.page(
      {
        task: {
          team: { workspaceId },
          ...(query.teamId ? { teamId: query.teamId } : {}),
        },
        ...(query.status ? { status: query.status } : {}),
        ...(query.taskId ? { taskId: query.taskId } : {}),
      },
      query,
    );
  }

  private async page(
    where: Prisma.OpenWorkRequestWhereInput,
    query: PageQuery,
  ) {
    const [total, rows] = await Promise.all([
      this.prisma.openWorkRequest.count({ where }),
      this.prisma.openWorkRequest.findMany({
        where,
        select: REQUEST_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
    ]);
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: rows.map(formatRequest),
    };
  }

  private async task(
    tx: Db,
    taskId: string,
    access: WorkspaceAccess,
    userId: string,
  ) {
    const row = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      select: TASK_SELECT,
    });
    return presentTask(tx, row, access.role, userId, this.risk);
  }
}

/** Trạng thái lưu của đăng ký; TEMPORARILY_FULL được suy ra riêng từ slot. */
function openState(task: LockedTask): 'NOT_OPENED' | 'OPEN' | 'CLOSED' {
  if (task.open_work_closed_at) return 'CLOSED';
  return task.open_work_opened_at ? 'OPEN' : 'NOT_OPENED';
}

function applyError(reason: BlockedReason): ApiException {
  switch (reason) {
    case 'NOT_OPENED':
    case 'CLOSED':
      return new ApiException(
        'OPEN_WORK_CLOSED',
        422,
        'Đăng ký Open Work chưa mở hoặc đã đóng.',
        { openWorkState: reason },
      );
    case 'TEMPORARILY_FULL':
      return new ApiException(
        'OPEN_WORK_TEMPORARILY_FULL',
        409,
        'Hết suất tạm thời do lời mời chờ xác nhận',
      );
    case 'TASK_STATUS_NOT_ALLOWED':
      return new ApiException(
        'INVALID_STATE_TRANSITION',
        422,
        'Chỉ Apply khi task ở TO_DO hoặc IN_PROGRESS.',
      );
    case 'ALREADY_RESPONSIBLE':
    case 'DUPLICATE_PENDING':
      return new ApiException(
        'UNIQUE_CONFLICT',
        409,
        reason === 'ALREADY_RESPONSIBLE'
          ? 'Bạn đã là R của task này.'
          : 'Bạn đã có request đang chờ duyệt trên task này.',
        { blockedReason: reason },
      );
  }
}

/** Khóa task trước rồi tới request, cùng thứ tự với assignment, để không deadlock. */
async function lockRequest(tx: Db, requestId: string) {
  const ref = await tx.openWorkRequest.findUnique({
    where: { id: requestId },
    select: { taskId: true },
  });
  if (!ref) throw requestNotFound();
  const task = await lockTask(tx, ref.taskId);
  const [request] = await tx.$queryRaw<LockedRequest[]>`
    SELECT id, task_id, requester_user_id, status::text AS status
    FROM open_work_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
  if (!request) throw requestNotFound();
  return { task, request };
}

function assertPending(request: LockedRequest): void {
  if (request.status !== 'PENDING') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Request không còn ở trạng thái PENDING.',
      { currentStatus: request.status },
    );
  }
}

function requestNotFound(): ApiException {
  return new ApiException(
    'NOT_FOUND',
    404,
    'Không tìm thấy request Open Work được yêu cầu.',
  );
}

export function formatRequest(row: RequestRow) {
  return {
    id: row.id,
    taskId: row.taskId,
    taskTitle: row.task.title,
    requesterUserId: row.requesterUserId,
    status: row.status,
    reason: row.reason,
    decisionReasonCode: row.decisionReasonCode,
    decisionReason: row.decisionReason,
    decidedByUserId: row.decidedByUserId,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
