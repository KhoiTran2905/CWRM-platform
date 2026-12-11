import { Injectable } from '@nestjs/common';
import { AssignmentService } from '../assignment/assignment.service.js';
import { OpenWorkService } from '../assignment/open-work.service.js';
import { CapacityService } from '../capacity/capacity.service.js';
import { Clock } from '../common/clock.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TaskRiskReader } from '../task/task-risk.reader.js';
import { TASK_STATUSES, TaskListQuery } from '../task/task.dto.js';
import {
  presentTasks,
  TASK_SELECT,
  TaskService,
} from '../task/task.service.js';
import type { WorkspaceAccess } from '../workspace/workspace.decorators.js';
import type { MyWorkQuery } from './dashboard.dto.js';
import { r09Horizons } from './r09-horizons.js';

/** Dashboard S11 (C53-RV03): chỉ đọc, mọi số đếm lấy từ dữ liệu thật và snapshot đã lưu. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly tasks: TaskService,
    private readonly risk: TaskRiskReader,
    private readonly assignments: AssignmentService,
    private readonly openWork: OpenWorkService,
    private readonly capacity: CapacityService,
  ) {}

  /** WORKSPACE_MANAGER ở guard. Số đếm theo task dùng cùng bộ lọc với danh sách task. */
  async manager(access: WorkspaceAccess, userId: string, query: TaskListQuery) {
    const { workspaceId } = access;
    const where = await this.tasks.listWhere(access, userId, query);
    const [page, statuses, open, milestoneReadyCount, capacityCount] =
      await Promise.all([
        this.tasks.list(access, userId, query),
        this.prisma.task.groupBy({ by: ['status'], where, _count: true }),
        this.openTaskIds(where),
        this.prisma.milestone.count({
          where: {
            status: 'OPEN',
            team: { workspaceId },
            ...(query.teamId ? { teamId: query.teamId } : {}),
            tasks: { some: {}, every: { status: 'DONE' } },
          },
        }),
        this.prisma.memberCapacity.count({
          where: { workspaceId, status: 'PENDING_APPROVAL' },
        }),
      ]);
    const [withdrawalCount, requestCount, awaitingReviewCount] =
      await Promise.all([
        this.prisma.withdrawalRequest.count({
          where: { status: 'PENDING', assignment: { task: where } },
        }),
        this.prisma.openWorkRequest.count({
          where: { status: 'PENDING', task: where },
        }),
        this.prisma.task.count({
          where: { AND: [where, { status: 'REVIEW' }] },
        }),
      ]);
    const risks = [
      ...(await this.risk.summaries(this.prisma, workspaceId, open)).values(),
    ];
    const atLevel = (level: string) =>
      risks.filter((r) => r.riskLevel === level).length;
    const { items, ...paging } = page;
    return {
      countsByStatus: Object.fromEntries(
        TASK_STATUSES.map((status) => [
          status,
          statuses.find((row) => row.status === status)?._count ?? 0,
        ]),
      ),
      countsByRiskLevel: {
        LOW: atLevel('LOW'),
        MEDIUM: atLevel('MEDIUM'),
        HIGH: atLevel('HIGH'),
      },
      riskNotCurrentTaskCount:
        open.length - risks.filter((r) => r.isCurrent).length,
      partialCoverageTaskCount: risks.filter(
        (r) => r.evaluationCoverage === 'PARTIAL',
      ).length,
      overloadedMembers: await this.overloadedMembers(open, userId),
      milestoneReadyCount,
      pendingWithdrawalRequestCount: withdrawalCount,
      pendingCapacityApprovalCount: capacityCount,
      pendingOpenWorkRequestCount: requestCount,
      awaitingReviewCount,
      tasks: items,
      ...paging,
    };
  }

  /** WORKSPACE_MEMBER ở guard; chỉ dữ liệu của người gọi. */
  async myWork(access: WorkspaceAccess, userId: string, query: MyWorkQuery) {
    const { workspaceId } = access;
    const myTasks = Object.assign(new TaskListQuery(), {
      workspaceId,
      responsibleUserId: userId,
      page: query.myTasksPage,
      pageSize: query.myTasksPageSize,
    });
    const where = await this.tasks.listWhere(access, userId, myTasks);
    const [tasks, assignments, requests, unconfirmed, capacity, open] =
      await Promise.all([
        this.tasks.list(access, userId, myTasks),
        this.assignments.listMine(userId, {
          workspaceId,
          status: 'PENDING_ACCEPTANCE',
          active: true,
          page: query.pendingDirectAssignmentsPage,
          pageSize: query.pendingDirectAssignmentsPageSize,
        }),
        this.openWork.listMine(userId, {
          workspaceId,
          page: query.myOpenWorkRequestsPage,
          pageSize: query.myOpenWorkRequestsPageSize,
        }),
        // Task đang làm mà người gọi là R chưa xác nhận hoàn thành phần việc.
        this.prisma.task.findMany({
          where: {
            AND: [
              where,
              {
                status: 'IN_PROGRESS',
                assignments: {
                  some: {
                    userId,
                    status: 'ACCEPTED',
                    endedAt: null,
                    confirmedAt: null,
                  },
                },
              },
            ],
          },
          select: TASK_SELECT,
          orderBy: [{ deadlineAt: 'asc' }, { id: 'asc' }],
        }),
        this.capacity.getMine(workspaceId, userId),
        this.openTaskIds(where),
      ]);
    const horizons = await r09Horizons(
      this.prisma,
      open,
      { userId, isManager: false },
      this.clock.now(),
    );
    return {
      myTasks: tasks,
      pendingDirectAssignments: assignments,
      myOpenWorkRequests: requests,
      tasksAwaitingMyConfirmation: await presentTasks(
        this.prisma,
        unconfirmed,
        access.role,
        userId,
        this.risk,
      ),
      myWorkload: {
        capacity,
        r09Horizons: horizons.map((h) => ({
          horizonAt: h.horizonAt,
          approvedWeeklyHours: h.approvedWeeklyHours,
          availableHours: h.availableHours,
          cumulativeRemainingHours: h.cumulativeRemainingHours,
          workloadRatioPercent: h.workloadRatioPercent,
        })),
      },
      counts: {
        myTasks: tasks.total,
        pendingDirectAssignments: assignments.total,
        myOpenWorkRequests: requests.total,
        tasksAwaitingMyConfirmation: unconfirmed.length,
      },
    };
  }

  private async openTaskIds(where: Prisma.TaskWhereInput) {
    const rows = await this.prisma.task.findMany({
      where: { AND: [where, { status: { not: 'DONE' } }] },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  private async overloadedMembers(taskIds: string[], managerId: string) {
    const overloaded = (
      await r09Horizons(
        this.prisma,
        taskIds,
        { userId: managerId, isManager: true },
        this.clock.now(),
      )
    ).filter(
      (h) => h.workloadRatioPercent !== null && h.workloadRatioPercent > 100,
    );
    const accounts = await this.prisma.account.findMany({
      where: { id: { in: overloaded.map((h) => h.subjectUserId) } },
      select: { id: true, displayName: true },
    });
    const names = new Map(accounts.map((a) => [a.id, a.displayName]));
    return overloaded.map((h) => ({
      subjectUserId: h.subjectUserId,
      displayName: names.get(h.subjectUserId) ?? '',
      horizonAt: h.horizonAt,
      workloadRatioPercent: h.workloadRatioPercent!,
      affectedTaskCount: h.taskIds.size,
    }));
  }
}
