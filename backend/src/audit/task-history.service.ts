import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import {
  pageArgs,
  type Page,
  type PageQuery,
} from '../common/pagination.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';

interface HistoryViewer {
  userId: string;
  isManager: boolean;
}

/**
 * Trường before/after mà Member cùng team đã đọc được qua API task, assignment, checklist, blocker và dependency.
 * Allowlist: trường audit mới mặc định chỉ Manager thấy.
 */
const MEMBER_FIELDS = new Set([
  // Task
  'teamId',
  'title',
  'description',
  'milestoneId',
  'accountableUserId',
  'consultantUserIds',
  'informedUserIds',
  'status',
  'priority',
  'deadlineAt',
  'deadlineType',
  'assignmentMode',
  'requiredPeople',
  'requiredRoleIds',
  'requiredSkillIds',
  'progress',
  'effortEstimateHours',
  'effortActualHours',
  'openWorkState',
  'closedReason',
  'reworkAssignmentIds',
  'version',
  // Assignment
  'taskId',
  'userId',
  'source',
  'taskRoleId',
  'endedReason',
  'replacesAssignmentId',
  'replacedByAssignmentId',
  'remainingEffortHours',
  'confirmedAt',
  // Checklist, blocker, Work Update, dependency
  'assignmentId',
  'isDone',
  'position',
  'accountableException',
  'activityType',
  'predecessorTaskId',
  'successorTaskId',
  'taskVersion',
  'successorVersion',
]);

/** Đọc audit_logs theo task cho GET /tasks/{taskId}/history; TASK_ACCESS đã kiểm ở guard. */
@Injectable()
export class TaskHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(taskIdParam: string, viewer: HistoryViewer, query: PageQuery) {
    // JSON trong audit so khớp phân biệt hoa thường, còn UUID trên URL thì không.
    const taskId = taskIdParam.toLowerCase();
    const [assignments, requests, withdrawals] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { taskId },
        select: { id: true, userId: true },
      }),
      // Như API tương ứng: Member chỉ biết request Open Work và yêu cầu rút việc của chính mình.
      this.prisma.openWorkRequest.findMany({
        where: {
          taskId,
          ...(viewer.isManager ? {} : { requesterUserId: viewer.userId }),
        },
        select: { id: true },
      }),
      this.prisma.withdrawalRequest.findMany({
        where: {
          assignment: {
            taskId,
            ...(viewer.isManager ? {} : { userId: viewer.userId }),
          },
        },
        select: { id: true },
      }),
    ]);
    const ids = (rows: { id: string }[]) => ({ in: rows.map((r) => r.id) });
    // shortcut: lọc JSON không có index riêng, chỉ dùng tiền tố object_type; thêm cột task_id khi audit lớn.
    const where: Prisma.AuditLogWhereInput = {
      OR: [
        { objectType: 'TASK', objectId: taskId },
        { objectType: 'ASSIGNMENT', objectId: ids(assignments) },
        { objectType: 'OPEN_WORK_REQUEST', objectId: ids(requests) },
        { objectType: 'WITHDRAWAL_REQUEST', objectId: ids(withdrawals) },
        {
          objectType: { in: ['CHECKLIST_ITEM', 'BLOCKER', 'WORK_UPDATE'] },
          afterValue: { path: ['taskId'], equals: taskId },
        },
        // Dependency bị gỡ thì dòng gốc đã xóa, chỉ còn successorTaskId trong audit.
        {
          objectType: 'TASK_DEPENDENCY',
          OR: [
            { beforeValue: { path: ['successorTaskId'], equals: taskId } },
            { afterValue: { path: ['successorTaskId'], equals: taskId } },
          ],
        },
      ],
    };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageArgs(query),
      }),
    ]);
    const ownIds = new Set(
      [
        ...assignments.filter((a) => a.userId === viewer.userId),
        ...requests,
        ...withdrawals,
      ].map((r) => r.id),
    );
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: rows.map((row) => {
        // Manager thấy đủ; Member thấy đủ ở phần của mình.
        const full = viewer.isManager || ownIds.has(row.objectId);
        // Lý do trên assignment của người khác là trao đổi giữa Manager và người đó; lý do từ chối thì contract đã công khai.
        const reasonVisible =
          full ||
          row.objectType !== 'ASSIGNMENT' ||
          row.action === 'ASSIGNMENT_DECLINED';
        return {
          id: row.id,
          actorUserId: row.actorUserId,
          actorKind: row.actorKind,
          objectType: row.objectType,
          objectId: row.objectId,
          action: row.action,
          before: visible(row.beforeValue, full),
          after: visible(row.afterValue, full),
          reason: reasonVisible ? row.reason : null,
          createdAt: row.createdAt.toISOString(),
        };
      }),
    } satisfies Page<unknown>;
  }
}

function visible(value: Prisma.JsonValue, full: boolean) {
  if (value === null || full) return value;
  return Object.fromEntries(
    Object.entries(value).filter(([field]) => MEMBER_FIELDS.has(field)),
  );
}
