import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { Clock } from '../common/clock.js';
import { ApiException } from '../common/errors/api.exception.js';
import { pageArgs, type Page } from '../common/pagination.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AlertListQuery } from './alert.dto.js';
import { lockTeamRole } from './risk-ai-context.js';

/**
 * Quyền hiện tại của người gọi với chủ thể alert: alert theo task cần TASK_ACCESS (membership workspace ACTIVE,
 * Member còn cần team ACTIVE); alert MILESTONE_CONFIRMATION cần Manager ACTIVE của workspace.
 */
function visibleTo(userId: string): Prisma.AlertWhereInput {
  const activeIn = { some: { userId, status: 'ACTIVE' as const } };
  const managerIn = {
    some: { userId, status: 'ACTIVE' as const, role: 'MANAGER' as const },
  };
  return {
    OR: [
      {
        task: {
          team: {
            OR: [
              { workspace: { memberships: managerIn } },
              {
                workspace: { memberships: activeIn },
                memberships: activeIn,
              },
            ],
          },
        },
      },
      { milestone: { team: { workspace: { memberships: managerIn } } } },
    ],
  };
}

@Injectable()
export class AlertService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** listMyAlerts — SELF: alert mà người gọi là người nhận và vẫn còn quyền với task/milestone. */
  async list(
    userId: string,
    query: AlertListQuery,
  ): Promise<Page<ReturnType<typeof formatAlert>>> {
    const filters: Prisma.AlertWhereInput[] = [
      { recipients: { some: { userId } } },
      visibleTo(userId),
    ];
    if (query.workspaceId)
      filters.push({
        OR: [
          { task: { team: { workspaceId: query.workspaceId } } },
          { milestone: { team: { workspaceId: query.workspaceId } } },
        ],
      });
    if (query.status) filters.push({ status: query.status });
    if (query.resolved !== undefined)
      filters.push({ status: query.resolved ? 'RESOLVED' : 'OPEN' });
    if (query.type) filters.push({ type: query.type });
    if (query.groupKey) filters.push({ groupKey: query.groupKey });
    if (query.unread !== undefined)
      filters.push({
        recipients: {
          some: query.unread
            ? { userId, readAt: null }
            : { userId, readAt: { not: null } },
        },
      });
    const where: Prisma.AlertWhereInput = { AND: filters };
    const [rows, total] = await Promise.all([
      this.prisma.alert.findMany({
        where,
        orderBy: [{ openedAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
        select: alertSelect(userId),
      }),
      this.prisma.alert.count({ where }),
    ]);
    return {
      items: rows.map(formatAlert),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /**
   * markAlertRead — SELF: chỉ cập nhật readAt của người gọi, không resolve alert; gọi lại giữ readAt đầu tiên.
   * Kiểm quyền và ghi trong cùng transaction, giữ khóa dòng quyền: quyền hay người nhận đổi đồng thời thì trả 404/403
   * theo trạng thái sau cùng, không ghi sai quyền (C53-RV05).
   */
  markRead(alertId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const team = { select: { id: true, workspaceId: true } };
      const alert = await tx.alert.findUnique({
        where: { id: alertId },
        select: {
          task: { select: { team } },
          milestone: { select: { team } },
        },
      });
      const owner = alert?.task?.team ?? alert?.milestone?.team;
      const role = owner
        ? await lockTeamRole(tx, owner.workspaceId, owner.id, userId)
        : null;
      if (!role || (!alert!.task && role !== 'MANAGER'))
        throw new ApiException('NOT_FOUND', 404, 'Không tìm thấy cảnh báo.');
      await tx.alertRecipient.updateMany({
        where: { alertId, userId, readAt: null },
        data: { readAt: this.clock.now() },
      });
      const row = await tx.alertRecipient.findUnique({
        where: { alertId_userId: { alertId, userId } },
        select: {
          alertId: true,
          userId: true,
          recipientLabels: true,
          readAt: true,
        },
      });
      if (!row)
        throw new ApiException(
          'FORBIDDEN',
          403,
          'Bạn không phải người nhận cảnh báo này.',
        );
      return { ...row, readAt: row.readAt?.toISOString() ?? null };
    });
  }
}

function alertSelect(userId: string) {
  return {
    id: true,
    taskId: true,
    milestoneId: true,
    type: true,
    groupKey: true,
    ruleId: true,
    currentSnapshotId: true,
    riskLevel: true,
    status: true,
    openedAt: true,
    resolvedAt: true,
    task: { select: { title: true } },
    milestone: { select: { name: true } },
    recipients: { where: { userId }, select: { readAt: true } },
  } satisfies Prisma.AlertSelect;
}

function formatAlert(
  row: Prisma.AlertGetPayload<{ select: ReturnType<typeof alertSelect> }>,
) {
  return {
    id: row.id,
    taskId: row.taskId,
    taskTitle: row.task?.title ?? null,
    milestoneId: row.milestoneId,
    milestoneName: row.milestone?.name ?? null,
    type: row.type,
    groupKey: row.groupKey,
    ruleId: row.ruleId,
    currentSnapshotId: row.currentSnapshotId,
    riskLevel: row.riskLevel,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    unread: row.recipients[0]?.readAt === null,
  };
}
