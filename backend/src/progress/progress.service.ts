import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  ASSIGNMENT_SELECT,
  bumpTask,
  forbidden,
  formatAssignment,
  lockAssignment,
  lockTask,
  type LockedTask,
} from '../assignment/assignment.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import { pageArgs, type PageQuery } from '../common/pagination.dto.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  assertAccountableManager,
  presentTask,
  recordQualifyingActivity,
  TASK_SELECT,
} from '../task/task.service.js';
import { TaskRiskReader } from '../task/task-risk.reader.js';
import type { WorkspaceAccess } from '../workspace/workspace.decorators.js';
import type {
  BlockerCreateRequest,
  CommentCreateRequest,
  EffortAllocationRequest,
  ManagerInterventionRequest,
  ProgressUpdateRequest,
  RemainingEffortRequest,
  ResolveBlockerRequest,
  TaskBlockRequest,
  TaskUnblockRequest,
  WorkUpdateCreateRequest,
} from './progress.dto.js';

type Db = Prisma.TransactionClient;
type Decimal = Prisma.Decimal;

const WORKING = ['IN_PROGRESS', 'BLOCKED'];
const NEWEST_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }] as const;

/**
 * Progress, can thiệp của Manager, effort theo R, blocker, BLOCKED/unblock, comment và Work Update (WP-036, S07/S08).
 * Thao tác ghi khóa task FOR UPDATE trước, cùng thứ tự với assignment và luồng Review.
 * R13 chỉ reset bởi progress đổi thật, checklist, xác nhận và Work Update; comment và can thiệp quản lý không reset.
 */
@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly risk: TaskRiskReader,
  ) {}

  async listProgressUpdates(taskId: string, query: PageQuery) {
    const where = { taskId };
    const [total, rows] = await Promise.all([
      this.prisma.progressUpdate.count({ where }),
      this.prisma.progressUpdate.findMany({
        where,
        orderBy: [...NEWEST_FIRST],
        ...pageArgs(query),
      }),
    ]);
    return page(query, total, rows.map(formatProgressUpdate));
  }

  /** Manager hoặc R; task IN_PROGRESS/BLOCKED. Giá trị trùng là no-op: update null, không reset R13. */
  createProgressUpdate(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: ProgressUpdateRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      const mine = await activeResponsibleId(tx, taskId, actorUserId);
      if (access.role !== 'MANAGER' && !mine) throw forbidden();
      assertVersion(task, input.expectedVersion);
      assertStatus(
        task,
        WORKING,
        'Chỉ cập nhật progress khi task IN_PROGRESS hoặc BLOCKED.',
      );
      const current = await taskNumbers(tx, taskId);
      if (current.progress === input.progress) {
        return {
          update: null,
          task: await this.task(tx, taskId, access, actorUserId),
        };
      }
      const now = this.clock.now();
      const update = await tx.progressUpdate.create({
        data: {
          taskId,
          authorUserId: actorUserId,
          progress: input.progress,
          note: input.note || null,
          createdAt: now,
        },
      });
      await tx.task.update({
        where: { id: taskId },
        data: {
          progress: input.progress,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await recordQualifyingActivity(tx, taskId, 'PROGRESS_CHANGED', now);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_PROGRESS_UPDATED',
        before: { progress: current.progress, version: task.version },
        after: { progress: input.progress, version: task.version + 1 },
        at: now,
      });
      return {
        update: formatProgressUpdate(update),
        task: await this.task(tx, taskId, access, actorUserId),
      };
    });
  }

  /**
   * WORKSPACE_MANAGER; đổi progress (IN_PROGRESS/BLOCKED) và/hoặc effortActualHours (IN_PROGRESS/BLOCKED/REVIEW).
   * Không reset R13. intervention dựng từ audit record. Không có thay đổi thật thì trả 400.
   */
  createIntervention(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: ManagerInterventionRequest,
  ) {
    if (input.progress === undefined && input.effortActualHours === undefined) {
      const message = 'Cần gửi progress hoặc effortActualHours.';
      throw new ApiException('VALIDATION_ERROR', 400, message, {
        fields: { progress: [message], effortActualHours: [message] },
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      assertVersion(task, input.expectedVersion);
      if (input.progress !== undefined) {
        assertStatus(
          task,
          WORKING,
          'Chỉ chỉnh progress khi task IN_PROGRESS hoặc BLOCKED.',
        );
      }
      if (input.effortActualHours !== undefined) {
        assertStatus(
          task,
          [...WORKING, 'REVIEW'],
          'Chỉ chỉnh effort thực tế khi task IN_PROGRESS, BLOCKED hoặc REVIEW.',
        );
      }
      const current = await taskNumbers(tx, taskId);
      const actualBefore = toNumber(current.effortActualHours);
      const progressAfter = input.progress ?? current.progress;
      const actualAfter = input.effortActualHours ?? actualBefore;
      if (progressAfter === current.progress && actualAfter === actualBefore) {
        throw new ApiException(
          'VALIDATION_ERROR',
          400,
          'Giá trị gửi lên trùng giá trị hiện tại; không có gì để điều chỉnh.',
          { fields: { request: ['Không có thay đổi.'] } },
        );
      }
      const now = this.clock.now();
      await tx.task.update({
        where: { id: taskId },
        data: {
          progress: progressAfter,
          effortActualHours: actualAfter,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      if (progressAfter !== current.progress) {
        await tx.progressUpdate.create({
          data: {
            taskId,
            authorUserId: actorUserId,
            progress: progressAfter,
            note: input.reason,
            createdAt: now,
          },
        });
      }
      const auditId = await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_MANAGER_INTERVENTION',
        before: {
          progress: current.progress,
          effortActualHours: actualBefore,
          version: task.version,
        },
        after: {
          progress: progressAfter,
          effortActualHours: actualAfter,
          version: task.version + 1,
        },
        reason: input.reason,
        at: now,
      });
      return {
        intervention: {
          id: auditId,
          taskId,
          actorUserId,
          reason: input.reason,
          progressBefore: current.progress,
          progressAfter,
          effortActualHoursBefore: actualBefore,
          effortActualHoursAfter: actualAfter,
          createdAt: now.toISOString(),
        },
        task: await this.task(tx, taskId, access, actorUserId),
      };
    });
  }

  /**
   * WORKSPACE_MANAGER; expectedVersion của assignment; chỉ R Accepted hiệu lực, task chưa DONE.
   * Tổng estimate của các R hiệu lực không vượt estimate của task; task chưa có estimate thì chỉ cho 0/null.
   */
  allocateEffort(
    assignmentId: string,
    actorUserId: string,
    input: EffortAllocationRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, assignment } = await lockAssignment(tx, assignmentId);
      assertAssignmentVersion(assignment.version, input.expectedVersion);
      assertActiveResponsible(assignment);
      assertNotDone(task);
      const rows = await tx.assignment.findMany({
        where: { taskId: task.id, status: 'ACCEPTED', endedAt: null },
        select: { id: true, effortEstimateHours: true },
      });
      const before = toNumber(
        rows.find((row) => row.id === assignmentId)?.effortEstimateHours ??
          null,
      );
      if (before === input.estimateHours)
        return this.assignment(tx, assignmentId);
      const others = rows
        .filter((row) => row.id !== assignmentId)
        .reduce(
          (sum, row) => sum + (toNumber(row.effortEstimateHours) ?? 0),
          0,
        );
      const estimate = toNumber(
        (await taskNumbers(tx, task.id)).effortEstimateHours,
      );
      const requested = input.estimateHours ?? 0;
      // So sánh theo đơn vị 0,01 giờ để tránh sai số dấu phẩy động.
      if (
        Math.round((others + requested) * 100) >
        Math.round((estimate ?? 0) * 100)
      ) {
        throw new ApiException(
          'EFFORT_ALLOCATION_EXCEEDED',
          422,
          'Tổng effort phân bổ cho các R vượt effort ước tính của task.',
          {
            taskEffortEstimateHours: estimate,
            allocatedToOthersHours: others,
            requestedHours: requested,
          },
        );
      }
      const now = this.clock.now();
      await tx.assignment.update({
        where: { id: assignmentId },
        data: {
          effortEstimateHours: input.estimateHours,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: assignmentId,
        action: 'ASSIGNMENT_EFFORT_ALLOCATED',
        before: { effortEstimateHours: before, version: assignment.version },
        after: {
          effortEstimateHours: input.estimateHours,
          version: assignment.version + 1,
        },
        at: now,
      });
      return this.assignment(tx, assignmentId);
    });
  }

  /** Chủ R (ASSIGNMENT_OWNER) hoặc Manager kèm reason; 0 hợp lệ, null là chưa khai; không reset R13. */
  updateRemainingEffort(
    assignmentId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: RemainingEffortRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, assignment } = await lockAssignment(tx, assignmentId);
      const owner = assignment.user_id === actorUserId;
      if (!owner && access.role !== 'MANAGER') throw forbidden();
      if (!owner && !input.reason) {
        const message = 'Manager cập nhật thay R phải ghi reason.';
        throw new ApiException('VALIDATION_ERROR', 400, message, {
          fields: { reason: [message] },
        });
      }
      assertAssignmentVersion(assignment.version, input.expectedVersion);
      assertActiveResponsible(assignment);
      assertNotDone(task);
      const row = await tx.assignment.findUniqueOrThrow({
        where: { id: assignmentId },
        select: { remainingEffortHours: true },
      });
      const before = toNumber(row.remainingEffortHours);
      if (before === input.remainingEffortHours) {
        return this.assignment(tx, assignmentId);
      }
      const now = this.clock.now();
      await tx.assignment.update({
        where: { id: assignmentId },
        data: {
          remainingEffortHours: input.remainingEffortHours,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'ASSIGNMENT',
        objectId: assignmentId,
        action: 'ASSIGNMENT_REMAINING_EFFORT_UPDATED',
        before: { remainingEffortHours: before, version: assignment.version },
        after: {
          remainingEffortHours: input.remainingEffortHours,
          version: assignment.version + 1,
        },
        reason: input.reason ?? null,
        at: now,
      });
      // shortcut: chưa đánh giá lại R09 sau khi đổi remaining effort; hook sự kiện risk thuộc WP-037 (CWRM-53).
      return this.assignment(tx, assignmentId);
    });
  }

  async listBlockers(taskId: string, query: PageQuery) {
    const where = { taskId };
    const [total, rows] = await Promise.all([
      this.prisma.blocker.count({ where }),
      this.prisma.blocker.findMany({
        where,
        orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
        ...pageArgs(query),
      }),
    ]);
    return page(query, total, rows.map(formatBlocker));
  }

  /** TASK_RESPONSIBLE; task IN_PROGRESS/BLOCKED. Mở blocker không đổi status task; tăng version task. */
  createBlocker(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: BlockerCreateRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      const assignmentId = await activeResponsibleId(tx, taskId, actorUserId);
      if (!assignmentId) throw forbidden();
      assertStatus(
        task,
        WORKING,
        'Chỉ báo blocker khi task IN_PROGRESS hoặc BLOCKED.',
      );
      const now = this.clock.now();
      const blocker = await tx.blocker.create({
        data: {
          taskId,
          assignmentId,
          reportedByUserId: actorUserId,
          cause: input.cause,
          impact: input.impact,
          status: 'OPEN',
          openedAt: now,
          createdAt: now,
        },
      });
      await bumpTask(tx, taskId, now);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'BLOCKER',
        objectId: blocker.id,
        action: 'BLOCKER_OPENED',
        after: {
          taskId,
          assignmentId,
          status: 'OPEN',
          taskVersion: task.version + 1,
        },
        at: now,
      });
      return {
        blocker: formatBlocker(blocker),
        task: await this.task(tx, taskId, access, actorUserId),
      };
    });
  }

  /**
   * FINAL-06: assignment gắn blocker còn hiệu lực thì chỉ chủ R resolve. Ngoại lệ PM-03: assignment đã kết thúc thì
   * chỉ A hiện hành (Manager ACTIVE) resolve, resolutionNote bắt buộc. Không tự unblock, không đổi progress hay R.
   */
  resolveBlocker(
    blockerId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: ResolveBlockerRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const ref = await tx.blocker.findUnique({
        where: { id: blockerId },
        select: { taskId: true },
      });
      if (!ref) throw blockerNotFound();
      // Mọi thao tác ghi blocker khóa task trước, nên dòng blocker đọc sau đây không bị đổi song song.
      const task = await lockTask(tx, ref.taskId);
      const blocker = await tx.blocker.findUniqueOrThrow({
        where: { id: blockerId },
        include: {
          assignment: { select: { userId: true, status: true, endedAt: true } },
          task: { select: { accountableUserId: true } },
        },
      });
      const assignmentActive =
        blocker.assignment.status === 'ACCEPTED' && !blocker.assignment.endedAt;
      if (assignmentActive) {
        if (blocker.assignment.userId !== actorUserId) throw forbidden();
      } else {
        if (
          access.role !== 'MANAGER' ||
          blocker.task.accountableUserId !== actorUserId
        ) {
          throw forbidden();
        }
        await assertAccountableManager(
          tx,
          task.workspace_id,
          task.team_id,
          actorUserId,
        );
        if (!input.resolutionNote) {
          const message =
            'A resolve blocker của assignment đã kết thúc phải ghi resolutionNote (PM-03).';
          throw new ApiException('VALIDATION_ERROR', 400, message, {
            fields: { resolutionNote: [message] },
          });
        }
      }
      if (blocker.status !== 'OPEN') {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          422,
          'Blocker đã được giải quyết.',
          { currentStatus: blocker.status },
        );
      }
      const now = this.clock.now();
      const resolved = await tx.blocker.update({
        where: { id: blockerId },
        data: {
          status: 'RESOLVED',
          resolvedAt: now,
          resolvedByUserId: actorUserId,
          resolutionNote: input.resolutionNote ?? null,
        },
      });
      await bumpTask(tx, task.id, now);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'BLOCKER',
        objectId: blockerId,
        action: 'BLOCKER_RESOLVED',
        before: { status: 'OPEN' },
        after: {
          status: 'RESOLVED',
          taskId: task.id,
          assignmentId: blocker.assignmentId,
          accountableException: !assignmentActive,
          taskVersion: task.version + 1,
        },
        reason: input.resolutionNote ?? null,
        at: now,
      });
      return {
        blocker: formatBlocker(resolved),
        task: await this.task(tx, task.id, access, actorUserId),
      };
    });
  }

  /** WORKSPACE_MANAGER; IN_PROGRESS → BLOCKED, mở một đợt blocked_periods. Không tự gọi khi có blocker. */
  block(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: TaskBlockRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      assertVersion(task, input.expectedVersion);
      assertStatus(
        task,
        ['IN_PROGRESS'],
        'Chỉ chuyển BLOCKED được từ IN_PROGRESS.',
      );
      const now = this.clock.now();
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: 'BLOCKED',
          currentInProgressSince: null,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await tx.blockedPeriod.create({
        data: {
          taskId,
          actorUserId,
          reason: input.reason,
          startedAt: now,
          createdAt: now,
        },
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_BLOCKED',
        before: { status: task.status, version: task.version },
        after: { status: 'BLOCKED', version: task.version + 1 },
        reason: input.reason,
        at: now,
      });
      return this.task(tx, taskId, access, actorUserId);
    });
  }

  /** WORKSPACE_MANAGER; BLOCKED → IN_PROGRESS khi không còn blocker OPEN; đóng đợt BLOCKED, mở đợt R13 mới. */
  unblock(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: TaskUnblockRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      assertVersion(task, input.expectedVersion);
      assertStatus(task, ['BLOCKED'], 'Chỉ unblock được task BLOCKED.');
      const openBlockerCount = await tx.blocker.count({
        where: { taskId, status: 'OPEN' },
      });
      if (openBlockerCount > 0) {
        throw new ApiException(
          'OPEN_BLOCKERS_EXIST',
          422,
          'Task còn blocker OPEN nên chưa unblock được.',
          { openBlockerCount },
        );
      }
      const now = this.clock.now();
      const reason = input.reason || null;
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: 'IN_PROGRESS',
          currentInProgressSince: now,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await tx.blockedPeriod.updateMany({
        where: { taskId, endedAt: null },
        data: { endedAt: now, endedByUserId: actorUserId, endReason: reason },
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_UNBLOCKED',
        before: { status: task.status, version: task.version },
        after: { status: 'IN_PROGRESS', version: task.version + 1 },
        reason,
        at: now,
      });
      return this.task(tx, taskId, access, actorUserId);
    });
  }

  async listComments(taskId: string, query: PageQuery) {
    const where = { taskId };
    const [total, rows] = await Promise.all([
      this.prisma.taskComment.count({ where }),
      this.prisma.taskComment.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
    ]);
    return page(query, total, rows.map(formatComment));
  }

  /** TASK_ACCESS; không reset R13, không vào AI context, không đổi version task. */
  async createComment(
    taskId: string,
    actorUserId: string,
    input: CommentCreateRequest,
  ) {
    const row = await this.prisma.taskComment.create({
      data: {
        taskId,
        authorUserId: actorUserId,
        body: input.body,
        createdAt: this.clock.now(),
      },
    });
    return formatComment(row);
  }

  async listWorkUpdates(taskId: string, query: PageQuery) {
    const where = { taskId };
    const [total, rows] = await Promise.all([
      this.prisma.workUpdate.count({ where }),
      this.prisma.workUpdate.findMany({
        where,
        orderBy: [...NEWEST_FIRST],
        ...pageArgs(query),
      }),
    ]);
    return page(query, total, rows.map(formatWorkUpdate));
  }

  /**
   * Manager hoặc R; task chưa DONE. Append-only, createdAt do server tạo. Trùng y nguyên Work Update gần nhất của cùng
   * tác giả trên task trả 422 và không lưu. Khóa task để hai request trùng chạy tuần tự. Lưu được thì reset R13.
   */
  createWorkUpdate(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: WorkUpdateCreateRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      const assignmentId = await activeResponsibleId(tx, taskId, actorUserId);
      if (access.role !== 'MANAGER' && !assignmentId) throw forbidden();
      assertNotDone(task);
      const contentHash = createHash('sha256')
        .update(input.content)
        .digest('hex');
      const latest = await tx.workUpdate.findFirst({
        where: { taskId, authorUserId: actorUserId },
        orderBy: [...NEWEST_FIRST],
        select: { contentHash: true, content: true },
      });
      if (
        latest?.contentHash === contentHash &&
        latest.content === input.content
      ) {
        throw new ApiException(
          'WORK_UPDATE_DUPLICATE',
          422,
          'Nội dung trùng với Work Update gần nhất của bạn trên task này.',
        );
      }
      const now = this.clock.now();
      const row = await tx.workUpdate.create({
        data: {
          taskId,
          authorUserId: actorUserId,
          assignmentId,
          content: input.content,
          outputUrl: input.outputUrl ?? null,
          contentHash,
          createdAt: now,
        },
      });
      await recordQualifyingActivity(tx, taskId, 'WORK_UPDATE', now);
      // C52-RV03: truy vết hoạt động R13 cùng transaction; Task.version không tăng nên ghi version tại thời điểm đó.
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'WORK_UPDATE',
        objectId: row.id,
        action: 'WORK_UPDATE_CREATED',
        after: {
          taskId,
          taskVersion: task.version,
          assignmentId,
          activityType: 'WORK_UPDATE',
        },
        at: now,
      });
      return formatWorkUpdate(row);
    });
  }

  private async task(
    tx: Db,
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
  ) {
    const row = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      select: TASK_SELECT,
    });
    return presentTask(tx, row, access.role, actorUserId, this.risk);
  }

  private async assignment(tx: Db, assignmentId: string) {
    const row = await tx.assignment.findUniqueOrThrow({
      where: { id: assignmentId },
      select: ASSIGNMENT_SELECT,
    });
    return formatAssignment(row);
  }
}

/** Assignment R Accepted còn hiệu lực của người gọi trên task, hoặc null. */
async function activeResponsibleId(tx: Db, taskId: string, userId: string) {
  const row = await tx.assignment.findFirst({
    where: { taskId, userId, status: 'ACCEPTED', endedAt: null },
    select: { id: true },
  });
  return row?.id ?? null;
}

async function taskNumbers(tx: Db, taskId: string) {
  return tx.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      progress: true,
      effortActualHours: true,
      effortEstimateHours: true,
    },
  });
}

function assertVersion(task: LockedTask, expectedVersion: number): void {
  if (task.version !== expectedVersion) throw versionConflict(task.version);
}

function assertAssignmentVersion(current: number, expected: number): void {
  if (current !== expected) throw versionConflict(current);
}

function assertStatus(task: LockedTask, allowed: string[], message: string) {
  if (!allowed.includes(task.status)) {
    throw new ApiException('INVALID_STATE_TRANSITION', 422, message, {
      currentStatus: task.status,
    });
  }
}

function assertNotDone(task: LockedTask): void {
  assertStatus(
    task,
    ['TO_DO', 'IN_PROGRESS', 'BLOCKED', 'REVIEW'],
    'Task đã DONE nên không ghi thêm được.',
  );
}

function assertActiveResponsible(assignment: {
  status: string;
  ended_at: Date | null;
}): void {
  if (assignment.status !== 'ACCEPTED' || assignment.ended_at) {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Chỉ thao tác được trên R Accepted còn hiệu lực.',
      { currentStatus: assignment.status },
    );
  }
}

function blockerNotFound(): ApiException {
  return new ApiException(
    'NOT_FOUND',
    404,
    'Không tìm thấy blocker được yêu cầu.',
  );
}

function toNumber(value: Decimal | null): number | null {
  return value === null ? null : Number(value);
}

function page<T>(query: PageQuery, total: number, items: T[]) {
  return { items, page: query.page, pageSize: query.pageSize, total };
}

function formatProgressUpdate(row: {
  id: string;
  taskId: string;
  authorUserId: string;
  progress: number;
  note: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    taskId: row.taskId,
    authorUserId: row.authorUserId,
    progress: row.progress,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

function formatBlocker(row: {
  id: string;
  taskId: string;
  assignmentId: string;
  reportedByUserId: string;
  cause: string;
  impact: string;
  status: string;
  openedAt: Date;
  resolvedAt: Date | null;
  resolvedByUserId: string | null;
  resolutionNote: string | null;
}) {
  return {
    id: row.id,
    taskId: row.taskId,
    assignmentId: row.assignmentId,
    reportedByUserId: row.reportedByUserId,
    cause: row.cause,
    impact: row.impact,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedByUserId: row.resolvedByUserId,
    resolutionNote: row.resolutionNote,
  };
}

function formatComment(row: {
  id: string;
  taskId: string;
  authorUserId: string;
  body: string;
  createdAt: Date;
}) {
  return {
    id: row.id,
    taskId: row.taskId,
    authorUserId: row.authorUserId,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
  };
}

function formatWorkUpdate(row: {
  id: string;
  taskId: string;
  authorUserId: string;
  assignmentId: string | null;
  content: string;
  outputUrl: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    taskId: row.taskId,
    authorUserId: row.authorUserId,
    assignmentId: row.assignmentId,
    content: row.content,
    outputUrl: row.outputUrl,
    createdAt: row.createdAt.toISOString(),
  };
}
