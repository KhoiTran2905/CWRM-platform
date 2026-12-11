import { Injectable } from '@nestjs/common';
import {
  ASSIGNMENT_SELECT,
  assertActiveTeamMembers,
  bumpTask,
  formatAssignment,
  forbidden,
  lockAssignment,
  lockTask,
  type LockedAssignment,
  type LockedTask,
} from '../assignment/assignment.service.js';
import type { VersionActionRequest } from '../assignment/open-work.dto.js';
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
  ChecklistItemCreateRequest,
  ChecklistItemPatchRequest,
  RaciContactsRequest,
  TransferAccountabilityRequest,
} from './raci.dto.js';
import { MAX_POSITION } from './raci.dto.js';

type Db = Prisma.TransactionClient;

const CHECKLIST_ITEM_SELECT = {
  id: true,
  assignmentId: true,
  title: true,
  isDone: true,
  position: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} as const;

type ChecklistItemRow = Prisma.ChecklistItemGetPayload<{
  select: typeof CHECKLIST_ITEM_SELECT;
}>;

const CHECKLIST_ORDER = [
  { position: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
] as const satisfies Prisma.ChecklistItemOrderByWithRelationInput[];

/** RACI (C/I, chuyển A), checklist theo assignment và xác nhận của R (WP-026). Không có quyền nào từ nhãn RACI. */
@Injectable()
export class RaciService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly risk: TaskRiskReader,
  ) {}

  async getRaci(taskId: string) {
    return raciView(this.prisma, taskId);
  }

  /** WORKSPACE_MANAGER; task chưa DONE; C/I phải là thành viên ACTIVE của team. Gửi đúng tập hiện có là no-op. */
  setContacts(taskId: string, actorUserId: string, input: RaciContactsRequest) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      assertVersion(task, input.expectedVersion);
      assertNotDone(task);
      const before = await raciView(tx, taskId);
      const same = (a: string[], b: string[]) =>
        a.length === b.length && [...b].sort().every((id, i) => id === a[i]);
      if (
        same(before.consultantUserIds, input.consultantUserIds) &&
        same(before.informedUserIds, input.informedUserIds)
      ) {
        return before;
      }
      const userIds = [
        ...new Set([...input.consultantUserIds, ...input.informedUserIds]),
      ];
      if (userIds.length > 0) {
        await assertActiveTeamMembers(tx, task.team_id, userIds);
      }
      const now = this.clock.now();
      await tx.taskRaciContact.deleteMany({ where: { taskId } });
      await tx.taskRaciContact.createMany({
        data: [
          ...input.consultantUserIds.map((userId) => ({ userId, label: 'C' })),
          ...input.informedUserIds.map((userId) => ({ userId, label: 'I' })),
        ].map((row) => ({
          ...row,
          taskId,
          assignedByUserId: actorUserId,
          createdAt: now,
        })),
      });
      await bumpTask(tx, taskId, now);
      const after = await raciView(tx, taskId);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_RACI_CONTACTS_CHANGED',
        before: {
          consultantUserIds: before.consultantUserIds,
          informedUserIds: before.informedUserIds,
          version: task.version,
        },
        after: {
          consultantUserIds: after.consultantUserIds,
          informedUserIds: after.informedUserIds,
          version: task.version + 1,
        },
        at: now,
      });
      return after;
    });
  }

  /** WORKSPACE_MANAGER; task chưa DONE; A mới là Manager ACTIVE và thành viên ACTIVE của team; lý do bắt buộc. */
  transferAccountability(
    taskId: string,
    actorUserId: string,
    input: TransferAccountabilityRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const task = await lockTask(tx, taskId);
      assertVersion(task, input.expectedVersion);
      assertNotDone(task);
      const before = await raciView(tx, taskId);
      if (before.accountableUserId === input.newAccountableUserId) {
        return before;
      }
      await assertAccountableManager(
        tx,
        task.workspace_id,
        task.team_id,
        input.newAccountableUserId,
      );
      const now = this.clock.now();
      await tx.task.update({
        where: { id: taskId },
        data: {
          accountableUserId: input.newAccountableUserId,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_ACCOUNTABLE_TRANSFERRED',
        before: {
          accountableUserId: before.accountableUserId,
          version: task.version,
        },
        after: {
          accountableUserId: input.newAccountableUserId,
          version: task.version + 1,
        },
        reason: input.reason,
        at: now,
      });
      return { ...before, accountableUserId: input.newAccountableUserId };
    });
  }

  /** TASK_ACCESS; mỗi nhóm là một R Accepted còn hiệu lực cùng checklist của R đó, phân trang theo nhóm. */
  async listChecklists(taskId: string, query: PageQuery) {
    const where = { taskId, status: 'ACCEPTED' as const, endedAt: null };
    const [total, rows] = await Promise.all([
      this.prisma.assignment.count({ where }),
      this.prisma.assignment.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
        select: {
          id: true,
          userId: true,
          confirmedAt: true,
          user: { select: { displayName: true } },
          taskRole: { select: { name: true } },
          checklistItems: {
            select: CHECKLIST_ITEM_SELECT,
            orderBy: CHECKLIST_ORDER,
          },
        },
      }),
    ]);
    return {
      items: rows.map((row) => ({
        assignmentId: row.id,
        userId: row.userId,
        displayName: row.user.displayName,
        taskRoleName: row.taskRole?.name ?? null,
        confirmedAt: row.confirmedAt?.toISOString() ?? null,
        items: row.checklistItems.map(formatItem),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** ASSIGNMENT_OWNER; task TO_DO/IN_PROGRESS/BLOCKED. Không gửi position thì thêm vào cuối. */
  createChecklistItem(
    assignmentId: string,
    actorUserId: string,
    input: ChecklistItemCreateRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockOwnedChecklist(tx, assignmentId, actorUserId);
      let position = input.position;
      if (position === undefined) {
        const last = await tx.checklistItem.aggregate({
          where: { assignmentId },
          _max: { position: true },
        });
        position = (last._max.position ?? -1) + 1;
        if (position > MAX_POSITION) {
          // Không tự dồn position (C51 #10490); để client gửi position cụ thể thay vì để tràn INTEGER thành 500.
          throw new ApiException(
            'VALIDATION_ERROR',
            400,
            'Không thêm vào cuối được vì position cuối đã đạt giới hạn; hãy gửi position cụ thể.',
            {
              fields: {
                position: ['position cuối đã đạt giới hạn 2147483647.'],
              },
            },
          );
        }
      }
      const now = this.clock.now();
      const row = await tx.checklistItem.create({
        data: {
          assignmentId,
          title: input.title,
          isDone: false,
          position,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        select: CHECKLIST_ITEM_SELECT,
      });
      return formatItem(row);
    });
  }

  /**
   * ASSIGNMENT_OWNER; expectedVersion là version của item. Đổi isDone thật khi task IN_PROGRESS là hoạt động
   * CHECKLIST_CHANGED của R13; gửi đúng giá trị đang có là no-op, không tăng version và không reset R13.
   */
  updateChecklistItem(
    itemId: string,
    actorUserId: string,
    input: ChecklistItemPatchRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { item, task } = await lockOwnedItem(tx, itemId, actorUserId);
      if (item.version !== input.expectedVersion) {
        throw versionConflict(item.version);
      }
      const data: Prisma.ChecklistItemUpdateInput = {};
      if (input.title !== undefined && input.title !== item.title) {
        data.title = input.title;
      }
      if (input.isDone !== undefined && input.isDone !== item.isDone) {
        data.isDone = input.isDone;
      }
      if (input.position !== undefined && input.position !== item.position) {
        data.position = input.position;
      }
      if (Object.keys(data).length === 0) return formatItem(item);
      const now = this.clock.now();
      const row = await tx.checklistItem.update({
        where: { id: itemId },
        data: { ...data, version: { increment: 1 }, updatedAt: now },
        select: CHECKLIST_ITEM_SELECT,
      });
      if (data.isDone !== undefined) {
        await recordQualifyingActivity(
          tx,
          item.taskId,
          'CHECKLIST_CHANGED',
          now,
        );
      }
      // C51-RV01: audit mọi thay đổi thật, cùng transaction; Task.version không tăng nên ghi lại để truy vết.
      const changed = Object.keys(data) as (keyof typeof data)[];
      const pick = (source: Record<string, unknown>) =>
        Object.fromEntries(changed.map((key) => [key, source[key]]));
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'CHECKLIST_ITEM',
        objectId: itemId,
        action:
          data.isDone !== undefined
            ? 'CHECKLIST_CHANGED'
            : 'CHECKLIST_ITEM_UPDATED',
        before: { ...pick(item), version: item.version },
        after: {
          ...pick(row),
          version: row.version,
          assignmentId: item.assignmentId,
          taskId: task.id,
          taskVersion: task.version,
        },
        at: now,
      });
      return formatItem(row);
    });
  }

  /** ASSIGNMENT_OWNER; task REVIEW/DONE chỉ đọc. */
  deleteChecklistItem(
    itemId: string,
    actorUserId: string,
    input: VersionActionRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { item } = await lockOwnedItem(tx, itemId, actorUserId);
      if (item.version !== input.expectedVersion) {
        throw versionConflict(item.version);
      }
      await tx.checklistItem.delete({ where: { id: itemId } });
    });
  }

  /**
   * ASSIGNMENT_OWNER; task IN_PROGRESS; expectedVersion là version của assignment. Checklist chưa xong chỉ
   * tạo warning. Xác nhận thật ghi confirmedAt và là hoạt động RESPONSIBLE_CONFIRMED của R13.
   */
  confirm(
    assignmentId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: VersionActionRequest,
  ) {
    return this.setConfirmation(assignmentId, access, actorUserId, input, true);
  }

  /** ASSIGNMENT_OWNER; task IN_PROGRESS; gỡ confirmedAt, không phải hoạt động R13. */
  unconfirm(
    assignmentId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: VersionActionRequest,
  ) {
    return this.setConfirmation(
      assignmentId,
      access,
      actorUserId,
      input,
      false,
    );
  }

  private setConfirmation(
    assignmentId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: VersionActionRequest,
    confirmed: boolean,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { task, assignment } = await lockOwnedAssignment(
        tx,
        assignmentId,
        actorUserId,
      );
      if (assignment.version !== input.expectedVersion) {
        throw versionConflict(assignment.version);
      }
      if (task.status !== 'IN_PROGRESS') {
        throw new ApiException(
          'INVALID_STATE_TRANSITION',
          422,
          confirmed
            ? 'Chỉ xác nhận phần việc được khi task IN_PROGRESS.'
            : 'Chỉ hủy xác nhận được khi task IN_PROGRESS.',
          { currentStatus: task.status },
        );
      }
      const current = await tx.assignment.findUniqueOrThrow({
        where: { id: assignmentId },
        select: { confirmedAt: true },
      });
      if (Boolean(current.confirmedAt) !== confirmed) {
        const now = this.clock.now();
        const updated = await tx.assignment.update({
          where: { id: assignmentId },
          data: {
            confirmedAt: confirmed ? now : null,
            version: { increment: 1 },
            updatedAt: now,
          },
          select: { version: true },
        });
        if (confirmed) {
          await recordQualifyingActivity(
            tx,
            task.id,
            'RESPONSIBLE_CONFIRMED',
            now,
          );
        }
        await this.audit.append(tx, {
          actorUserId,
          objectType: 'ASSIGNMENT',
          objectId: assignmentId,
          action: confirmed ? 'ASSIGNMENT_CONFIRMED' : 'ASSIGNMENT_UNCONFIRMED',
          before: {
            confirmedAt: current.confirmedAt?.toISOString() ?? null,
            version: assignment.version,
          },
          after: {
            confirmedAt: confirmed ? now.toISOString() : null,
            version: updated.version,
          },
          at: now,
        });
      }
      const [row, taskRow, incompleteItemCount] = await Promise.all([
        tx.assignment.findUniqueOrThrow({
          where: { id: assignmentId },
          select: ASSIGNMENT_SELECT,
        }),
        tx.task.findUniqueOrThrow({
          where: { id: task.id },
          select: TASK_SELECT,
        }),
        tx.checklistItem.count({ where: { assignmentId, isDone: false } }),
      ]);
      return {
        assignment: formatAssignment(row),
        task: await presentTask(
          tx,
          taskRow,
          access.role,
          actorUserId,
          this.risk,
        ),
        warnings:
          confirmed && incompleteItemCount > 0
            ? [{ code: 'CHECKLIST_INCOMPLETE', incompleteItemCount }]
            : [],
      };
    });
  }
}

async function raciView(db: Db | PrismaService, taskId: string) {
  const row = await db.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      accountableUserId: true,
      assignments: {
        where: { status: 'ACCEPTED', endedAt: null },
        select: { userId: true },
        orderBy: { createdAt: 'asc' },
      },
      raciContacts: {
        select: { userId: true, label: true },
        orderBy: { userId: 'asc' },
      },
    },
  });
  return {
    accountableUserId: row.accountableUserId,
    responsibleUserIds: row.assignments.map((a) => a.userId),
    consultantUserIds: row.raciContacts
      .filter((c) => c.label === 'C')
      .map((c) => c.userId),
    informedUserIds: row.raciContacts
      .filter((c) => c.label === 'I')
      .map((c) => c.userId),
  };
}

/** Khóa task rồi assignment; người gọi phải là chủ một R Accepted còn hiệu lực. */
async function lockOwnedAssignment(
  tx: Db,
  assignmentId: string,
  actorUserId: string,
): Promise<{ task: LockedTask; assignment: LockedAssignment }> {
  const locked = await lockAssignment(tx, assignmentId);
  if (locked.assignment.user_id !== actorUserId) throw forbidden();
  if (locked.assignment.ended_at || locked.assignment.status !== 'ACCEPTED') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Chỉ R Accepted còn hiệu lực mới thao tác được phần việc này.',
      { currentStatus: locked.assignment.status },
    );
  }
  return locked;
}

/** Chủ R sửa checklist khi task TO_DO/IN_PROGRESS/BLOCKED; task REVIEW/DONE chỉ đọc. */
async function lockOwnedChecklist(
  tx: Db,
  assignmentId: string,
  actorUserId: string,
) {
  const locked = await lockOwnedAssignment(tx, assignmentId, actorUserId);
  if (!['TO_DO', 'IN_PROGRESS', 'BLOCKED'].includes(locked.task.status)) {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Checklist chỉ sửa được khi task TO_DO, IN_PROGRESS hoặc BLOCKED.',
      { currentStatus: locked.task.status },
    );
  }
  return locked;
}

async function lockOwnedItem(tx: Db, itemId: string, actorUserId: string) {
  const ref = await tx.checklistItem.findUnique({
    where: { id: itemId },
    select: { assignmentId: true },
  });
  if (!ref) throw itemNotFound();
  // Mọi thao tác checklist khóa task FOR UPDATE trước, nên item đọc sau đây không bị đổi song song.
  const { task } = await lockOwnedChecklist(tx, ref.assignmentId, actorUserId);
  const row = await tx.checklistItem.findUnique({
    where: { id: itemId },
    select: CHECKLIST_ITEM_SELECT,
  });
  if (!row) throw itemNotFound();
  return { item: { ...row, taskId: task.id }, task };
}

function itemNotFound(): ApiException {
  return new ApiException(
    'NOT_FOUND',
    404,
    'Không tìm thấy mục checklist được yêu cầu.',
  );
}

function assertVersion(task: LockedTask, expectedVersion: number): void {
  if (task.version !== expectedVersion) throw versionConflict(task.version);
}

function assertNotDone(task: LockedTask): void {
  if (task.status === 'DONE') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Task đã DONE nên không đổi RACI được.',
      { currentStatus: task.status },
    );
  }
}

function formatItem(row: ChecklistItemRow) {
  return {
    id: row.id,
    assignmentId: row.assignmentId,
    title: row.title,
    isDone: row.isDone,
    position: row.position,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
