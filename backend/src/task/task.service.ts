import { Injectable } from '@nestjs/common';
import {
  closeOpenWork,
  countOccupied,
} from '../assignment/assignment.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { versionConflict } from '../common/errors/version-conflict.js';
import { pageArgs } from '../common/pagination.dto.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { QualifyingActivityType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { WorkspaceAccess } from '../workspace/workspace.decorators.js';
import { TaskRiskReader, type TaskRiskSummary } from './task-risk.reader.js';
import type {
  RequiredPeoplePatchRequest,
  TaskCreateRequest,
  TaskListQuery,
  TaskPatchRequest,
} from './task.dto.js';

type Db = Prisma.TransactionClient;

/** Dữ liệu tối thiểu của task ở đầu kia một dependency; đủ cho TaskDependencySummary, kể cả task khác team. */
const DEPENDENCY_TASK_SELECT = {
  id: true,
  title: true,
  teamId: true,
  status: true,
  deadlineAt: true,
  team: { select: { name: true } },
} as const;

export const TASK_SELECT = {
  id: true,
  teamId: true,
  milestoneId: true,
  accountableUserId: true,
  title: true,
  description: true,
  status: true,
  assignmentMode: true,
  openWorkOpenedAt: true,
  openWorkClosedAt: true,
  openWorkClosedReason: true,
  priority: true,
  deadlineAt: true,
  deadlineType: true,
  effortEstimateHours: true,
  effortActualHours: true,
  requiredPeople: true,
  progress: true,
  resultText: true,
  resultUrl: true,
  startedAt: true,
  currentInProgressSince: true,
  lastQualifyingActivityAt: true,
  lastQualifyingActivityType: true,
  currentReviewSince: true,
  completedAt: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  team: { select: { name: true, workspaceId: true } },
  milestone: { select: { name: true } },
  accountableMembership: {
    select: { user: { select: { displayName: true } } },
  },
  roleRequirements: { select: { roleId: true }, orderBy: { roleId: 'asc' } },
  skillRequirements: { select: { skillId: true }, orderBy: { skillId: 'asc' } },
  /** Assignment chưa kết thúc: đủ để tính R, occupiedSlots và action của người xem. */
  assignments: {
    where: { endedAt: null },
    select: {
      id: true,
      userId: true,
      status: true,
      source: true,
      replacesAssignmentId: true,
      confirmedAt: true,
      effortEstimateHours: true,
      remainingEffortHours: true,
      user: { select: { displayName: true } },
      taskRole: { select: { name: true } },
      withdrawalRequests: {
        where: { status: 'PENDING' },
        select: { id: true, version: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  },
  raciContacts: {
    select: { userId: true, label: true },
    orderBy: { userId: 'asc' },
  },
  // Cả blocker đã resolve, để tính khoảng blocker liên tục (C52-RV01); blocker OPEN lọc lại trong formatTask.
  blockers: {
    select: {
      status: true,
      openedAt: true,
      resolvedAt: true,
      assignment: { select: { userId: true, status: true, endedAt: true } },
    },
    orderBy: { openedAt: 'asc' },
  },
  predecessorLinks: {
    select: { predecessor: { select: DEPENDENCY_TASK_SELECT } },
    orderBy: { createdAt: 'asc' },
  },
  successorLinks: {
    select: { successor: { select: DEPENDENCY_TASK_SELECT } },
    orderBy: { createdAt: 'asc' },
  },
  /** Request Open Work: đếm Pending cho Manager và lấy request mới nhất của người xem. */
  openWorkRequests: {
    select: { requesterUserId: true, status: true },
    orderBy: { createdAt: 'desc' },
  },
} as const;

type TaskRow = Prisma.TaskGetPayload<{ select: typeof TASK_SELECT }>;

interface LockedTask {
  id: string;
  team_id: string;
  milestone_id: string | null;
  status: string;
  deadline_type: 'FIXED' | 'FLEXIBLE';
  version: number;
}

/** Các trường sửa được qua PATCH /tasks/{taskId}, theo TaskPatchRequest. */
const PATCHABLE_FIELDS = [
  'title',
  'description',
  'milestoneId',
  'priority',
  'deadlineAt',
  'deadlineType',
  'effortEstimateHours',
  'requiredRoleIds',
  'requiredSkillIds',
] as const;
type PatchableField = (typeof PATCHABLE_FIELDS)[number];

@Injectable()
export class TaskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly risk: TaskRiskReader,
  ) {}

  async list(access: WorkspaceAccess, userId: string, query: TaskListQuery) {
    const where = await this.listWhere(access, userId, query);
    const [total, rows] = await Promise.all([
      this.prisma.task.count({ where }),
      this.prisma.task.findMany({
        where,
        select: TASK_SELECT,
        orderBy: [{ deadlineAt: 'asc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
    ]);
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: await presentTasks(
        this.prisma,
        rows,
        access.role,
        userId,
        this.risk,
      ),
    };
  }

  /**
   * Điều kiện của GET /tasks, dùng chung với dashboard. MANAGER thấy task của mọi team trong workspace, MEMBER chỉ
   * task của team mình đang là thành viên ACTIVE. riskLevel lọc theo risk.riskLevel của response Task.
   */
  async listWhere(
    access: WorkspaceAccess,
    userId: string,
    query: TaskListQuery,
  ): Promise<Prisma.TaskWhereInput> {
    return {
      ...(query.openWorkState
        ? await this.openWorkStateWhere(access.workspaceId, query.openWorkState)
        : {}),
      ...(query.riskLevel
        ? {
            AND: {
              id: {
                in: await this.risk.taskIdsAtLevel(
                  access.workspaceId,
                  query.riskLevel,
                ),
              },
            },
          }
        : {}),
      team: {
        workspaceId: access.workspaceId,
        ...(access.role === 'MANAGER'
          ? {}
          : { memberships: { some: { userId, status: 'ACTIVE' } } }),
      },
      ...(query.teamId ? { teamId: query.teamId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.assignmentMode ? { assignmentMode: query.assignmentMode } : {}),
      ...(query.accountableUserId
        ? { accountableUserId: query.accountableUserId }
        : {}),
      // R = assignment ACCEPTED chưa kết thúc, cùng định nghĩa với responsibleUserIds của formatTask.
      ...(query.responsibleUserId
        ? {
            assignments: {
              some: {
                userId: query.responsibleUserId,
                status: 'ACCEPTED',
                endedAt: null,
              },
            },
          }
        : {}),
      ...(query.deadlineBefore || query.deadlineAfter
        ? {
            deadlineAt: {
              ...(query.deadlineBefore
                ? { lt: new Date(query.deadlineBefore) }
                : {}),
              ...(query.deadlineAfter
                ? { gte: new Date(query.deadlineAfter) }
                : {}),
            },
          }
        : {}),
    };
  }

  /**
   * C50-RV01: cùng định nghĩa openWorkState với formatTask. OPEN và TEMPORARILY_FULL phụ thuộc số đếm assignment
   * nên lấy id bằng SQL; điều kiện nằm trong where nên lọc trước phân trang.
   */
  private async openWorkStateWhere(
    workspaceId: string,
    state: string,
  ): Promise<Prisma.TaskWhereInput> {
    if (state === 'CLOSED') return { openWorkClosedAt: { not: null } };
    if (state === 'NOT_OPENED') {
      return { openWorkOpenedAt: null, openWorkClosedAt: null };
    }
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT t.id FROM tasks t
      JOIN teams tm ON tm.id = t.team_id
      CROSS JOIN LATERAL (
        SELECT
          count(*) FILTER (WHERE a.status = 'ACCEPTED' OR (a.status = 'PENDING_ACCEPTANCE' AND a.source = 'DIRECT')) AS occupied,
          count(*) FILTER (WHERE a.status = 'ACCEPTED') AS accepted
        FROM assignments a WHERE a.task_id = t.id AND a.ended_at IS NULL
      ) c
      WHERE tm.workspace_id = ${workspaceId}::uuid
        AND t.open_work_opened_at IS NOT NULL AND t.open_work_closed_at IS NULL
        AND (c.occupied >= t.required_people AND c.accepted < t.required_people)
          = ${state === 'TEMPORARILY_FULL'}`;
    return { id: { in: rows.map((row) => row.id) } };
  }

  async get(taskId: string, access: WorkspaceAccess, userId: string) {
    const row = await this.prisma.task.findUniqueOrThrow({
      where: { id: taskId },
      select: TASK_SELECT,
    });
    return presentTask(this.prisma, row, access.role, userId, this.risk);
  }

  /**
   * Workspace lấy từ teamId trong body. Team ngoài phạm vi caller được thấy trả 400 như tham chiếu sai (C33-01.3);
   * thấy team mà không phải Manager trả 403. A được khóa FOR SHARE để không bị hạ quyền giữa lúc kiểm và lúc ghi.
   */
  async create(actorUserId: string, input: TaskCreateRequest) {
    return this.prisma.$transaction(async (tx) => {
      const team = await tx.team.findUnique({
        where: { id: input.teamId },
        select: { workspaceId: true },
      });
      const caller = team
        ? await tx.workspaceMembership.findUnique({
            where: {
              workspaceId_userId: {
                workspaceId: team.workspaceId,
                userId: actorUserId,
              },
            },
            select: { role: true, status: true },
          })
        : null;
      const callerInTeam =
        caller?.status === 'ACTIVE' &&
        (caller.role === 'MANAGER' ||
          (
            await tx.teamMembership.findUnique({
              where: {
                teamId_userId: { teamId: input.teamId, userId: actorUserId },
              },
              select: { status: true },
            })
          )?.status === 'ACTIVE');
      if (!team || !callerInTeam) {
        throw referenceError('teamId', 'Không tìm thấy team được yêu cầu.');
      }
      if (caller?.role !== 'MANAGER') {
        throw new ApiException(
          'FORBIDDEN',
          403,
          'Bạn không có quyền thực hiện thao tác này.',
        );
      }
      const workspaceId = team.workspaceId;

      await assertAccountableManager(
        tx,
        workspaceId,
        input.teamId,
        input.accountableUserId,
      );
      if (input.milestoneId !== undefined) {
        const milestones = await lockMilestones(tx, [input.milestoneId]);
        assertMilestone(
          milestones,
          workspaceId,
          input.teamId,
          input.milestoneId,
        );
        assertMilestoneOpen(milestones, [input.milestoneId]);
      }
      const roleIds = input.requiredRoleIds ?? [];
      const skillIds = input.requiredSkillIds ?? [];
      await assertLabels(tx, workspaceId, roleIds, skillIds);

      const now = this.clock.now();
      const task = await tx.task.create({
        data: {
          teamId: input.teamId,
          milestoneId: input.milestoneId ?? null,
          accountableUserId: input.accountableUserId,
          title: input.title,
          description: input.description ?? null,
          status: 'TO_DO',
          assignmentMode: input.assignmentMode,
          priority: input.priority,
          deadlineAt: new Date(input.deadlineAt),
          deadlineType: input.deadlineType,
          effortEstimateHours: input.effortEstimateHours ?? null,
          requiredPeople: input.requiredPeople,
          progress: 0,
          version: 1,
          createdAt: now,
          updatedAt: now,
          roleRequirements: {
            create: roleIds.map((roleId) => ({ roleId, createdAt: now })),
          },
          skillRequirements: {
            create: skillIds.map((skillId) => ({ skillId, createdAt: now })),
          },
        },
        select: TASK_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: task.id,
        action: 'TASK_CREATED',
        after: auditSnapshot(task),
        at: now,
      });
      return presentTask(tx, task, 'MANAGER', actorUserId, this.risk);
    });
  }

  /**
   * Thứ tự kiểm (C33-03.2, C34-05.3): request (tham chiếu milestone/role/skill), expectedVersion,
   * trạng thái (DONE không sửa, C34-05.6), lý do khi đổi deadline (C34-05.1), rồi mới xét no-op.
   * No-op không tăng version, không ghi audit (C34-05.5).
   */
  update(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: TaskPatchRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockTask(tx, taskId);
      // M-05: chỉ khi đổi milestone thật mới khóa và kiểm cả milestone cũ lẫn mới; gửi lại milestone đang có là no-op.
      const movedMilestoneIds =
        input.milestoneId !== undefined &&
        input.milestoneId !== locked.milestone_id
          ? [locked.milestone_id, input.milestoneId].filter(
              (id): id is string => id !== null,
            )
          : [];
      const milestones = await lockMilestones(tx, movedMilestoneIds);
      if (movedMilestoneIds.includes(input.milestoneId as string)) {
        assertMilestone(
          milestones,
          access.workspaceId,
          locked.team_id,
          input.milestoneId as string,
        );
      }
      await assertLabels(
        tx,
        access.workspaceId,
        input.requiredRoleIds ?? [],
        input.requiredSkillIds ?? [],
      );
      if (locked.version !== input.expectedVersion) {
        throw versionConflict(locked.version);
      }
      assertNotDone(locked.status);
      assertMilestoneOpen(milestones, movedMilestoneIds);

      const current = await tx.task.findUniqueOrThrow({
        where: { id: taskId },
        select: TASK_SELECT,
      });
      const before = patchView(current);
      const changed = PATCHABLE_FIELDS.filter(
        (field) =>
          input[field] !== undefined &&
          !sameValue(field, before[field], input[field]),
      );
      // C34-05.1: cần reason khi đổi loại deadline (cả hai chiều) hoặc đổi thời điểm của deadline đang FIXED.
      // Đổi thời điểm của deadline FLEXIBLE mà giữ loại thì không cần.
      const reasonRequired =
        changed.includes('deadlineType') ||
        (changed.includes('deadlineAt') && locked.deadline_type === 'FIXED');
      if (reasonRequired && !input.reason) {
        const message =
          'Đổi loại deadline, hoặc đổi thời điểm của deadline FIXED, cần ghi lý do (reason).';
        throw new ApiException('VALIDATION_ERROR', 400, message, {
          fields: { reason: [message] },
        });
      }
      if (changed.length === 0)
        return presentTask(tx, current, access.role, actorUserId, this.risk);
      if (changed.includes('effortEstimateHours')) {
        await assertEstimateCoversAllocation(
          tx,
          taskId,
          input.effortEstimateHours ?? null,
        );
      }

      const now = this.clock.now();
      const has = (field: PatchableField) => changed.includes(field);
      await tx.task.update({
        where: { id: taskId },
        data: {
          ...(has('title') ? { title: input.title } : {}),
          ...(has('description') ? { description: input.description } : {}),
          ...(has('milestoneId') ? { milestoneId: input.milestoneId } : {}),
          ...(has('priority') ? { priority: input.priority } : {}),
          ...(has('deadlineAt')
            ? { deadlineAt: new Date(input.deadlineAt!) }
            : {}),
          ...(has('deadlineType') ? { deadlineType: input.deadlineType } : {}),
          ...(has('effortEstimateHours')
            ? { effortEstimateHours: input.effortEstimateHours }
            : {}),
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      if (has('requiredRoleIds')) {
        await tx.taskRoleRequirement.deleteMany({ where: { taskId } });
        await tx.taskRoleRequirement.createMany({
          data: input.requiredRoleIds!.map((roleId) => ({
            taskId,
            roleId,
            createdAt: now,
          })),
        });
      }
      if (has('requiredSkillIds')) {
        await tx.taskSkillRequirement.deleteMany({ where: { taskId } });
        await tx.taskSkillRequirement.createMany({
          data: input.requiredSkillIds!.map((skillId) => ({
            taskId,
            skillId,
            createdAt: now,
          })),
        });
      }
      const updated = await tx.task.findUniqueOrThrow({
        where: { id: taskId },
        select: TASK_SELECT,
      });
      const after = patchView(updated);
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_UPDATED',
        before: {
          ...pick(before, changed),
          version: current.version,
        },
        after: { ...pick(after, changed), version: updated.version },
        reason: input.reason ?? null,
        at: now,
      });
      return presentTask(tx, updated, access.role, actorUserId, this.risk);
    });
  }

  /**
   * C34-06.5: không giảm dưới occupiedSlots (R Accepted + Direct Pending). Task đã khóa FOR UPDATE và mọi thao tác
   * assignment cũng khóa task trước, nên số đếm không đổi tới lúc ghi.
   */
  updateRequiredPeople(
    taskId: string,
    access: WorkspaceAccess,
    actorUserId: string,
    input: RequiredPeoplePatchRequest,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockTask(tx, taskId);
      if (locked.version !== input.expectedVersion) {
        throw versionConflict(locked.version);
      }
      assertNotDone(locked.status);
      const current = await tx.task.findUniqueOrThrow({
        where: { id: taskId },
        select: TASK_SELECT,
      });
      if (current.requiredPeople === input.requiredPeople) {
        return presentTask(tx, current, access.role, actorUserId, this.risk);
      }
      const occupiedSlots = countOccupied(current.assignments);
      if (input.requiredPeople < occupiedSlots) {
        throw new ApiException(
          'CAPACITY_EXCEEDED',
          409,
          'requiredPeople không được nhỏ hơn số chỗ đang giữ (R Accepted và Direct Pending).',
          { occupiedSlots, requiredPeople: input.requiredPeople },
        );
      }
      const now = this.clock.now();
      const accepted = current.assignments.filter(
        (a) => a.status === 'ACCEPTED',
      ).length;
      // C50-RV02: giảm xuống bằng số R thì đóng FILLED và reject Pending như khi duyệt đủ người; đã đóng thì không mở lại.
      if (
        current.openWorkOpenedAt &&
        !current.openWorkClosedAt &&
        accepted >= input.requiredPeople
      ) {
        await closeOpenWork(tx, taskId, 'FILLED', null, now);
      }
      const updated = await tx.task.update({
        where: { id: taskId },
        data: {
          requiredPeople: input.requiredPeople,
          version: { increment: 1 },
          updatedAt: now,
        },
        select: TASK_SELECT,
      });
      await this.audit.append(tx, {
        actorUserId,
        objectType: 'TASK',
        objectId: taskId,
        action: 'TASK_REQUIRED_PEOPLE_CHANGED',
        before: {
          requiredPeople: current.requiredPeople,
          version: current.version,
        },
        after: {
          requiredPeople: updated.requiredPeople,
          version: updated.version,
        },
        at: now,
      });
      return presentTask(tx, updated, access.role, actorUserId, this.risk);
    });
  }
}

async function lockTask(tx: Db, taskId: string): Promise<LockedTask> {
  const [row] = await tx.$queryRaw<LockedTask[]>`
    SELECT id, team_id, milestone_id, status::text AS status, deadline_type::text AS deadline_type, version
    FROM tasks WHERE id = ${taskId}::uuid FOR UPDATE`;
  if (!row) {
    throw new ApiException(
      'NOT_FOUND',
      404,
      'Không tìm thấy task được yêu cầu.',
    );
  }
  return row;
}

function assertNotDone(status: string): void {
  if (status === 'DONE') {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Task đã DONE nên không sửa được.',
      { currentStatus: status },
    );
  }
}

/**
 * A phải là Manager ACTIVE của workspace và thành viên ACTIVE của team. Khóa FOR SHARE hai dòng membership,
 * nên request hạ quyền hay gỡ người này (khóa FOR UPDATE ở MemberService/TeamService) phải chờ transaction này.
 */
export async function assertAccountableManager(
  tx: Db,
  workspaceId: string,
  teamId: string,
  userId: string,
): Promise<void> {
  const [workspaceRow] = await tx.$queryRaw<
    Array<{ role: string; status: string }>
  >`
    SELECT role::text AS role, status::text AS status FROM workspace_memberships
    WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId}::uuid FOR SHARE`;
  const [teamRow] = await tx.$queryRaw<Array<{ status: string }>>`
    SELECT status::text AS status FROM team_memberships
    WHERE team_id = ${teamId}::uuid AND user_id = ${userId}::uuid FOR SHARE`;
  if (
    workspaceRow?.role !== 'MANAGER' ||
    workspaceRow.status !== 'ACTIVE' ||
    teamRow?.status !== 'ACTIVE'
  ) {
    throw new ApiException(
      'ACCOUNTABLE_NOT_MANAGER',
      422,
      'Người chịu trách nhiệm (A) phải là Manager ACTIVE của workspace và thành viên ACTIVE của team.',
      { accountableUserId: userId },
    );
  }
}

interface LockedMilestone {
  id: string;
  team_id: string;
  workspace_id: string;
  status: string;
}

/**
 * Khóa FOR SHARE các milestone theo thứ tự id (tránh deadlock giữa hai request chuyển task ngược chiều).
 * MilestoneService.confirm khóa FOR UPDATE nên không gán, gỡ hay chuyển task được giữa lúc nó đếm và lúc ghi
 * COMPLETED; trạng thái đọc ở đây là bản đã commit sau khi chờ khóa.
 */
async function lockMilestones(
  tx: Db,
  ids: string[],
): Promise<Map<string, LockedMilestone>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<LockedMilestone[]>`
    SELECT m.id, m.team_id, t.workspace_id, m.status::text AS status
    FROM milestones m JOIN teams t ON t.id = m.team_id
    WHERE m.id = ANY(${[...new Set(ids)].sort()}::uuid[])
    ORDER BY m.id FOR SHARE OF m`;
  return new Map(rows.map((row) => [row.id, row]));
}

/** Milestone không có hoặc thuộc workspace khác là tham chiếu sai (400); cùng workspace nhưng khác team là 422. */
function assertMilestone(
  milestones: Map<string, LockedMilestone>,
  workspaceId: string,
  teamId: string,
  milestoneId: string,
): void {
  const milestone = milestones.get(milestoneId);
  if (milestone?.workspace_id !== workspaceId) {
    throw referenceError(
      'milestoneId',
      'Không tìm thấy milestone được yêu cầu.',
    );
  }
  if (milestone.team_id !== teamId) {
    throw new ApiException(
      'MILESTONE_TEAM_MISMATCH',
      422,
      'Milestone phải thuộc cùng team với task.',
    );
  }
}

/** M-05 (CWRM-39 #10349): tập task của milestone COMPLETED không đổi được, cả gán vào lẫn gỡ ra. */
function assertMilestoneOpen(
  milestones: Map<string, LockedMilestone>,
  ids: string[],
): void {
  const completed = ids.find(
    (id) => milestones.get(id)?.status === 'COMPLETED',
  );
  if (completed) {
    throw new ApiException(
      'INVALID_STATE_TRANSITION',
      422,
      'Milestone đã COMPLETED nên không gán thêm, gỡ hay chuyển task được.',
      { milestoneId: completed, milestoneStatus: 'COMPLETED' },
    );
  }
}

/** Role/skill yêu cầu phải thuộc workspace; sai thì 400 kèm danh sách ID không hợp lệ, không ghi một phần. */
async function assertLabels(
  tx: Db,
  workspaceId: string,
  roleIds: string[],
  skillIds: string[],
): Promise<void> {
  const [roles, skills] = await Promise.all([
    roleIds.length
      ? tx.role.findMany({
          where: { id: { in: roleIds }, workspaceId },
          select: { id: true },
        })
      : [],
    skillIds.length
      ? tx.skill.findMany({
          where: { id: { in: skillIds }, workspaceId },
          select: { id: true },
        })
      : [],
  ]);
  const knownRoles = new Set(roles.map((row) => row.id));
  const knownSkills = new Set(skills.map((row) => row.id));
  const unknownRoleIds = roleIds.filter((id) => !knownRoles.has(id));
  const unknownSkillIds = skillIds.filter((id) => !knownSkills.has(id));
  if (unknownRoleIds.length === 0 && unknownSkillIds.length === 0) return;

  const fields: Record<string, string[]> = {};
  if (unknownRoleIds.length) {
    fields.requiredRoleIds = ['Có role không thuộc workspace.'];
  }
  if (unknownSkillIds.length) {
    fields.requiredSkillIds = ['Có skill không thuộc workspace.'];
  }
  throw new ApiException(
    'VALIDATION_ERROR',
    400,
    'Có role hoặc skill không thuộc workspace.',
    {
      fields,
      ...(unknownRoleIds.length ? { unknownRoleIds } : {}),
      ...(unknownSkillIds.length ? { unknownSkillIds } : {}),
    },
  );
}

function referenceError(field: string, message: string): ApiException {
  return new ApiException('VALIDATION_ERROR', 400, message, {
    fields: { [field]: [message] },
  });
}

function toNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

/** Giá trị hiện tại của các trường sửa được, ở dạng so sánh được với request. */
function patchView(row: TaskRow): Record<PatchableField, unknown> {
  return {
    title: row.title,
    description: row.description,
    milestoneId: row.milestoneId,
    priority: row.priority,
    deadlineAt: row.deadlineAt.toISOString(),
    deadlineType: row.deadlineType,
    effortEstimateHours: toNumber(row.effortEstimateHours),
    requiredRoleIds: row.roleRequirements.map((item) => item.roleId),
    requiredSkillIds: row.skillRequirements.map((item) => item.skillId),
  };
}

function sameValue(field: PatchableField, current: unknown, next: unknown) {
  if (field === 'deadlineAt') {
    return new Date(next as string).toISOString() === current;
  }
  if (field === 'requiredRoleIds' || field === 'requiredSkillIds') {
    const a = [...(current as string[])].sort();
    const b = [...(next as string[])].sort();
    return a.length === b.length && a.every((id, index) => id === b[index]);
  }
  return current === next;
}

function pick(
  view: Record<PatchableField, unknown>,
  fields: readonly PatchableField[],
): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field, view[field]]));
}

function auditSnapshot(row: TaskRow): Record<string, unknown> {
  return {
    teamId: row.teamId,
    accountableUserId: row.accountableUserId,
    status: row.status,
    assignmentMode: row.assignmentMode,
    requiredPeople: row.requiredPeople,
    ...patchView(row),
    version: row.version,
  };
}

/**
 * Task theo schema Task của contract. Phần thuộc module chưa triển khai trả đúng hiện trạng, không bịa:
 * chưa có dependency, blocker, RACI contact hay risk snapshot.
 * availableActions chỉ gồm action đã có endpoint.
 */
/**
 * Hook R13 dùng chung (WP-026): caller chỉ gọi khi giá trị đổi thật và đã commit cùng transaction.
 * Chỉ ghi khi task IN_PROGRESS; không tăng version task để hoạt động của R không làm request sửa task bị 409.
 */
/**
 * C52-RV02: task đã khóa FOR UPDATE; estimate mới (hoặc null) không được nhỏ hơn tổng effort đã phân bổ cho R còn
 * hiệu lực. Không tự giảm allocation hay remaining của R. So theo đơn vị 0,01 giờ như allocateAssignmentEffort.
 */
async function assertEstimateCoversAllocation(
  tx: Db,
  taskId: string,
  estimate: number | null,
): Promise<void> {
  const { _sum } = await tx.assignment.aggregate({
    where: { taskId, status: 'ACCEPTED', endedAt: null },
    _sum: { effortEstimateHours: true },
  });
  const allocated = toNumber(_sum.effortEstimateHours) ?? 0;
  if (Math.round(allocated * 100) > Math.round((estimate ?? 0) * 100)) {
    throw new ApiException(
      'EFFORT_ALLOCATION_EXCEEDED',
      422,
      'Effort ước tính của task không được nhỏ hơn tổng effort đã phân bổ cho các R.',
      { taskEffortEstimateHours: estimate, allocatedHours: allocated },
    );
  }
}

/**
 * C52-RV01: đầu khoảng blocker liên tục đang mở — từ lúc task bắt đầu có blocker OPEN mà chưa lúc nào về 0.
 * Blocker đã resolve nối khoảng nếu resolvedAt >= đầu khoảng hiện tại. Không còn OPEN thì null. Dùng chung với R04/R05.
 */
export function continuousBlockerSince(
  blockers: { openedAt: Date; resolvedAt: Date | null }[],
): Date | null {
  const open = blockers.filter((b) => b.resolvedAt === null);
  if (open.length === 0) return null;
  let since = Math.min(...open.map((b) => b.openedAt.getTime()));
  const closed = blockers
    .filter((b) => b.resolvedAt !== null)
    .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime());
  for (let extended = true; extended;) {
    extended = false;
    for (const b of closed) {
      const opened = b.openedAt.getTime();
      if (opened < since && b.resolvedAt!.getTime() >= since) {
        since = opened;
        extended = true;
      }
    }
  }
  return new Date(since);
}

export async function recordQualifyingActivity(
  tx: Db,
  taskId: string,
  type: QualifyingActivityType,
  now: Date,
): Promise<void> {
  await tx.task.updateMany({
    where: { id: taskId, status: 'IN_PROGRESS' },
    data: { lastQualifyingActivityAt: now, lastQualifyingActivityType: type },
  });
}

/**
 * Số task phía sau (descendants) chưa DONE của từng task, không đếm trùng (UNION khử cặp root–task lặp).
 * Đồ thị không có vòng vì addTaskDependency chặn DEPENDENCY_CYCLE.
 */
export async function affectedTaskCounts(
  db: Db | PrismaService,
  taskIds: string[],
): Promise<Map<string, number>> {
  if (taskIds.length === 0) return new Map();
  const rows = await db.$queryRaw<Array<{ root: string; n: number }>>`
    WITH RECURSIVE d(root, id) AS (
      SELECT predecessor_task_id, successor_task_id FROM task_dependencies
      WHERE predecessor_task_id = ANY(${taskIds}::uuid[])
      UNION
      SELECT d.root, td.successor_task_id
      FROM d JOIN task_dependencies td ON td.predecessor_task_id = d.id
    )
    SELECT d.root::text AS root, count(*)::int AS n
    FROM d JOIN tasks t ON t.id = d.id
    WHERE t.status <> 'DONE'
    GROUP BY d.root`;
  return new Map(rows.map((row) => [row.root, row.n]));
}

/** formatTask kèm affectedTaskCount và risk; mọi response Task đi qua đây để số liệu nhất quán. */
export async function presentTask(
  db: Db | PrismaService,
  row: TaskRow,
  viewerRole: 'MANAGER' | 'MEMBER',
  viewerUserId: string,
  risk: TaskRiskReader,
) {
  const [task] = await presentTasks(db, [row], viewerRole, viewerUserId, risk);
  return task!;
}

/** Các task phải cùng workspace. */
export async function presentTasks(
  db: Db | PrismaService,
  rows: TaskRow[],
  viewerRole: 'MANAGER' | 'MEMBER',
  viewerUserId: string,
  risk: TaskRiskReader,
) {
  if (rows.length === 0) return [];
  const counts = await affectedTaskCounts(
    db,
    rows.map((row) => row.id),
  );
  const risks = await risk.summaries(db, rows[0]!.team.workspaceId, [
    ...new Set(
      rows.flatMap((row) => [
        row.id,
        ...row.predecessorLinks.map((link) => link.predecessor.id),
      ]),
    ),
  ]);
  return rows.map((row) =>
    formatTask(row, viewerRole, viewerUserId, counts.get(row.id) ?? 0, risks),
  );
}

type DependencyTaskRow = Prisma.TaskGetPayload<{
  select: typeof DEPENDENCY_TASK_SELECT;
}>;

/**
 * TaskDependencySummary. Cảnh báo chỉ cho predecessor chưa DONE, theo thứ tự: BLOCKED, đã quá deadline, rồi risk
 * snapshot hiện hành MEDIUM/HIGH.
 */
function dependencySummary(
  task: DependencyTaskRow,
  isPredecessor: boolean,
  risk?: TaskRiskSummary,
) {
  let dependencyWarning: string | null = null;
  if (isPredecessor && task.status === 'BLOCKED') {
    dependencyWarning = 'PREDECESSOR_BLOCKED';
  } else if (
    isPredecessor &&
    task.status !== 'DONE' &&
    task.deadlineAt.getTime() < Date.now()
  ) {
    dependencyWarning = 'PREDECESSOR_OVERDUE';
  } else if (isPredecessor && risk?.isCurrent && risk.riskLevel !== 'LOW') {
    dependencyWarning = 'PREDECESSOR_AT_RISK';
  }
  return {
    taskId: task.id,
    title: task.title,
    teamId: task.teamId,
    teamName: task.team.name,
    status: task.status,
    dependencyWarning,
  };
}

export function formatTask(
  row: TaskRow,
  viewerRole: 'MANAGER' | 'MEMBER',
  viewerUserId: string,
  affectedTaskCount: number,
  risks: ReadonlyMap<string, TaskRiskSummary>,
) {
  const isManager = viewerRole === 'MANAGER';
  const openBlockers = row.blockers.filter((b) => b.status === 'OPEN');
  const estimate = toNumber(row.effortEstimateHours);
  const responsible = row.assignments.filter((a) => a.status === 'ACCEPTED');
  const occupiedSlots = countOccupied(row.assignments);
  const allocated = responsible.reduce(
    (sum, a) => sum + (toNumber(a.effortEstimateHours) ?? 0),
    0,
  );
  const assignable = ['TO_DO', 'IN_PROGRESS', 'BLOCKED'].includes(row.status);
  const pendingRequests = row.openWorkRequests.filter(
    (r) => r.status === 'PENDING',
  );
  const myRequestStatus =
    row.openWorkRequests.find((r) => r.requesterUserId === viewerUserId)
      ?.status ?? null;
  // TEMPORARILY_FULL: đăng ký vẫn mở nhưng Direct Pending đang giữ hết chỗ còn thiếu.
  const openWorkState = row.openWorkClosedAt
    ? 'CLOSED'
    : !row.openWorkOpenedAt
      ? 'NOT_OPENED'
      : occupiedSlots >= row.requiredPeople &&
          responsible.length < row.requiredPeople
        ? 'TEMPORARILY_FULL'
        : 'OPEN';
  const openWorkActive =
    openWorkState === 'OPEN' || openWorkState === 'TEMPORARILY_FULL';
  const applyStatus = row.status === 'TO_DO' || row.status === 'IN_PROGRESS';
  const availableActions: string[] = [];
  if (isManager && row.status !== 'DONE') {
    availableActions.push('EDIT_TASK', 'UPDATE_REQUIRED_PEOPLE');
  }
  if (isManager && assignable && occupiedSlots < row.requiredPeople) {
    availableActions.push('CREATE_DIRECT_ASSIGNMENT');
  }
  if (isManager && assignable && row.assignments.length > 0) {
    availableActions.push('END_ASSIGNMENT', 'UPDATE_TASK_ROLE');
  }
  if (
    assignable &&
    row.assignments.some(
      (a) => a.userId === viewerUserId && a.status === 'PENDING_ACCEPTANCE',
    )
  ) {
    availableActions.push('RESPOND_TO_ASSIGNMENT');
  }
  if (
    isManager &&
    row.assignmentMode === 'OPEN_WORK' &&
    applyStatus &&
    !openWorkActive &&
    responsible.length < row.requiredPeople
  ) {
    availableActions.push('OPEN_OPEN_WORK');
  }
  if (isManager && openWorkActive) availableActions.push('CLOSE_OPEN_WORK');
  if (isManager && pendingRequests.length > 0) {
    availableActions.push(
      'APPROVE_OPEN_WORK_REQUEST',
      'REJECT_OPEN_WORK_REQUEST',
    );
  }
  if (
    !isManager &&
    openWorkState === 'OPEN' &&
    applyStatus &&
    myRequestStatus !== 'PENDING' &&
    !responsible.some((a) => a.userId === viewerUserId)
  ) {
    availableActions.push('REQUEST_OPEN_WORK');
  }
  if (myRequestStatus === 'PENDING') {
    availableActions.push('WITHDRAW_OPEN_WORK_REQUEST');
  }
  const withdrawing = responsible.filter(
    (a) => a.withdrawalRequests.length > 0,
  );
  const mine = responsible.find((a) => a.userId === viewerUserId);
  if (mine && assignable && mine.withdrawalRequests.length === 0) {
    availableActions.push('REQUEST_WITHDRAWAL');
  }
  if (mine && mine.withdrawalRequests.length > 0) {
    availableActions.push('CANCEL_WITHDRAWAL');
  }
  if (isManager && withdrawing.length > 0) {
    // Duyệt rút cần task cho phép đổi assignment và còn R khác; R cuối phải qua replacement.
    if (assignable && responsible.length > 1) {
      availableActions.push('APPROVE_WITHDRAWAL');
    }
    availableActions.push('REJECT_WITHDRAWAL');
  }
  const replacing = new Set(
    row.assignments
      .filter((a) => a.status === 'PENDING_ACCEPTANCE')
      .map((a) => a.replacesAssignmentId),
  );
  if (
    isManager &&
    assignable &&
    responsible.some((a) => !replacing.has(a.id))
  ) {
    availableActions.push('CREATE_REPLACEMENT');
  }
  if (isManager && row.status !== 'DONE') {
    availableActions.push('TRANSFER_ACCOUNTABILITY', 'UPDATE_RACI_CONTACTS');
  }
  const predecessorsDone = row.predecessorLinks.every(
    (link) => link.predecessor.status === 'DONE',
  );
  if (
    row.status === 'TO_DO' &&
    responsible.length > 0 &&
    predecessorsDone &&
    (isManager || mine)
  ) {
    availableActions.push('START');
  }
  if (
    mine &&
    row.status === 'IN_PROGRESS' &&
    row.progress === 100 &&
    responsible.every((a) => a.confirmedAt) &&
    openBlockers.length === 0
  ) {
    availableActions.push('SUBMIT_REVIEW');
  }
  if (
    isManager &&
    row.status === 'REVIEW' &&
    row.accountableUserId === viewerUserId
  ) {
    availableActions.push('APPROVE', 'RETURN');
  }
  if (mine && row.status === 'IN_PROGRESS') {
    availableActions.push(
      mine.confirmedAt ? 'UNCONFIRM_ASSIGNMENT' : 'CONFIRM_ASSIGNMENT',
    );
  }
  if (mine && assignable) availableActions.push('EDIT_CHECKLIST');
  // WP-036: progress, effort, blocker, Work Update, comment, dependency.
  const working = row.status === 'IN_PROGRESS' || row.status === 'BLOCKED';
  if (working && (isManager || mine)) availableActions.push('UPDATE_PROGRESS');
  if (isManager && (working || row.status === 'REVIEW')) {
    availableActions.push('CREATE_MANAGEMENT_INTERVENTION');
  }
  if (isManager && row.status === 'IN_PROGRESS') availableActions.push('BLOCK');
  if (isManager && row.status === 'BLOCKED' && openBlockers.length === 0) {
    availableActions.push('UNBLOCK');
  }
  if (row.status !== 'DONE' && responsible.length > 0) {
    if (isManager) availableActions.push('ALLOCATE_EFFORT');
    if (isManager || mine) availableActions.push('UPDATE_REMAINING_EFFORT');
  }
  if (mine && working) availableActions.push('CREATE_BLOCKER');
  // PM-03: chủ R resolve blocker của mình; A hiện hành chỉ resolve blocker mà assignment gắn với nó đã kết thúc.
  const canResolve = openBlockers.some((b) =>
    b.assignment.endedAt === null && b.assignment.status === 'ACCEPTED'
      ? b.assignment.userId === viewerUserId
      : isManager && row.accountableUserId === viewerUserId,
  );
  if (canResolve) availableActions.push('RESOLVE_BLOCKER');
  if (row.status !== 'DONE' && (isManager || mine)) {
    availableActions.push('CREATE_WORK_UPDATE');
  }
  availableActions.push('CREATE_COMMENT');
  if (isManager && row.status === 'TO_DO') {
    availableActions.push('ADD_DEPENDENCY');
    if (row.predecessorLinks.length > 0) {
      availableActions.push('REMOVE_DEPENDENCY');
    }
  }
  return {
    id: row.id,
    teamId: row.teamId,
    teamName: row.team.name,
    milestoneId: row.milestoneId,
    milestoneName: row.milestone?.name ?? null,
    title: row.title,
    description: row.description,
    accountableUserId: row.accountableUserId,
    accountableUser: {
      userId: row.accountableUserId,
      displayName: row.accountableMembership.user.displayName,
    },
    responsibleUserIds: responsible.map((a) => a.userId),
    responsibleUsers: responsible.map((a) => ({
      assignmentId: a.id,
      userId: a.userId,
      displayName: a.user.displayName,
      taskRoleName: a.taskRole?.name ?? null,
      confirmedAt: a.confirmedAt?.toISOString() ?? null,
      effortEstimateHours: toNumber(a.effortEstimateHours),
      remainingEffortHours: toNumber(a.remainingEffortHours),
    })),
    consultantUserIds: row.raciContacts
      .filter((c) => c.label === 'C')
      .map((c) => c.userId),
    informedUserIds: row.raciContacts
      .filter((c) => c.label === 'I')
      .map((c) => c.userId),
    requiredRoleIds: row.roleRequirements.map((item) => item.roleId),
    requiredSkillIds: row.skillRequirements.map((item) => item.skillId),
    predecessors: row.predecessorLinks.map((link) =>
      dependencySummary(link.predecessor, true, risks.get(link.predecessor.id)),
    ),
    successors: row.successorLinks.map((link) =>
      dependencySummary(link.successor, false),
    ),
    status: row.status,
    assignmentMode: row.assignmentMode,
    openWork: {
      state: openWorkState,
      closedReason: row.openWorkClosedReason,
      acceptedCount: responsible.length,
      occupiedSlots,
      requiredPeople: row.requiredPeople,
      pendingRequestCount: isManager ? pendingRequests.length : null,
    },
    priority: row.priority,
    deadlineAt: row.deadlineAt.toISOString(),
    deadlineType: row.deadlineType,
    effortEstimateHours: estimate,
    effortActualHours: toNumber(row.effortActualHours),
    unallocatedEffortHours:
      estimate === null ? null : Math.max(0, estimate - allocated),
    requiredPeople: row.requiredPeople,
    occupiedSlots,
    progress: row.progress,
    resultText: row.resultText,
    resultUrl: row.resultUrl,
    openBlockerCount: openBlockers.length,
    openBlockerSince:
      continuousBlockerSince(row.blockers)?.toISOString() ?? null,
    affectedTaskCount,
    risk: risks.get(row.id) ?? null,
    availableActions,
    myRequestStatus,
    // C49-RV02: chỉ withdrawal PENDING của chính người xem, đủ để gọi cancel sau khi tải lại trang.
    myPendingWithdrawal: mine?.withdrawalRequests[0]
      ? {
          id: mine.withdrawalRequests[0].id,
          assignmentId: mine.id,
          version: mine.withdrawalRequests[0].version,
        }
      : null,
    version: row.version,
    startedAt: row.startedAt?.toISOString() ?? null,
    currentInProgressSince: row.currentInProgressSince?.toISOString() ?? null,
    lastQualifyingActivityAt:
      row.lastQualifyingActivityAt?.toISOString() ?? null,
    lastQualifyingActivityType: row.lastQualifyingActivityType,
    currentReviewSince: row.currentReviewSince?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
