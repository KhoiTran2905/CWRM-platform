import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import type { WorkspaceRisk } from './risk-input.loader.js';

export type AlertType = 'RISK' | 'EARLY_DEPENDENCY' | 'MILESTONE_CONFIRMATION';
type Label = 'A' | 'R' | 'MANAGER';

export interface CurrentSnapshotRef {
  id: string;
  riskLevel: string;
  triggeredRules: string[];
}

interface DesiredAlert {
  type: AlertType;
  taskId: string | null;
  milestoneId: string | null;
  groupKey: string;
  ruleId: string | null;
  riskLevel: string | null;
  currentSnapshotId: string | null;
  recipients: Map<string, Label[]>;
}

const rank = (level: string | null) =>
  ['LOW', 'MEDIUM', 'HIGH'].indexOf(level ?? '');

const alertKey = (a: {
  type: string;
  taskId: string | null;
  milestoneId: string | null;
  groupKey: string;
}) => [a.type, a.taskId ?? '', a.milestoneId ?? '', a.groupKey].join('|');

/** Predecessor có thể thuộc team khác mà người nhận không được thấy, nên groupKey không chứa ID của nó. */
const opaquePredecessor = (taskId: string) =>
  createHash('sha256')
    .update(`early-dependency:${taskId}`)
    .digest('hex')
    .slice(0, 16);

/**
 * Đồng bộ alert OPEN của workspace với snapshot hiện hành (Architecture §5, openapi Alert):
 * - RISK: mỗi rule đang kích hoạt trên snapshot hiện hành của task chưa DONE; người nhận là A và R.
 * - EARLY_DEPENDENCY: task chưa DONE có predecessor trực tiếp chưa DONE mà snapshot hiện hành MEDIUM/HIGH;
 *   không chép riskLevel, không lan gián tiếp, độc lập R06/R07; người nhận là A và R của successor.
 * - MILESTONE_CONFIRMATION: milestone OPEN có task và mọi task DONE (READY); người nhận là Manager.
 * Alert hết nguyên nhân thì RESOLVED (giữ lịch sử); nguyên nhân quay lại thì mở alert mới.
 * Caller giữ khóa đánh giá của workspace và chỉ truyền snapshot hiện hành của mọi task chưa DONE.
 */
export async function reconcileAlerts(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  loaded: WorkspaceRisk,
  snapshots: ReadonlyMap<string, CurrentSnapshotRef>,
  now: Date,
): Promise<void> {
  const tasks = new Map(loaded.input.tasks.map((t) => [t.id, t]));
  const accountable = new Map(
    (
      await tx.task.findMany({
        where: { team: { workspaceId } },
        select: { id: true, accountableUserId: true },
      })
    ).map((t) => [t.id, t.accountableUserId]),
  );
  const milestones = await tx.milestone.findMany({
    where: { team: { workspaceId } },
    select: { id: true, status: true, tasks: { select: { status: true } } },
  });
  const managers = await tx.workspaceMembership.findMany({
    where: { workspaceId, role: 'MANAGER', status: 'ACTIVE' },
    select: { userId: true },
  });

  const taskRecipients = (taskId: string) => {
    const recipients = new Map<string, Label[]>([
      [accountable.get(taskId)!, ['A']],
    ]);
    for (const a of loaded.input.assignments)
      if (a.taskId === taskId)
        recipients.set(a.userId, [
          ...new Set([...(recipients.get(a.userId) ?? []), 'R' as const]),
        ]);
    return recipients;
  };
  const elevated = (taskId: string) => {
    const snapshot = snapshots.get(taskId);
    return snapshot && snapshot.riskLevel !== 'LOW' ? snapshot : undefined;
  };

  const desired = new Map<string, DesiredAlert>();
  const add = (alert: DesiredAlert) => desired.set(alertKey(alert), alert);
  for (const task of tasks.values()) {
    if (task.status === 'DONE') continue;
    const snapshot = elevated(task.id);
    for (const ruleId of snapshot?.triggeredRules ?? [])
      add({
        type: 'RISK',
        taskId: task.id,
        milestoneId: null,
        groupKey:
          (ruleId === 'R11' || ruleId === 'R12') && task.milestoneId
            ? `RISK:${ruleId}:${task.milestoneId}`
            : `RISK:${ruleId}`,
        ruleId,
        riskLevel: snapshot!.riskLevel,
        currentSnapshotId: snapshot!.id,
        recipients: taskRecipients(task.id),
      });
    for (const predecessorId of task.predecessorIds) {
      if (tasks.get(predecessorId)?.status === 'DONE') continue;
      if (!elevated(predecessorId)) continue;
      add({
        type: 'EARLY_DEPENDENCY',
        taskId: task.id,
        milestoneId: null,
        groupKey: `EARLY_DEPENDENCY:${opaquePredecessor(predecessorId)}`,
        ruleId: null,
        riskLevel: null,
        currentSnapshotId: null,
        recipients: taskRecipients(task.id),
      });
    }
  }
  for (const milestone of milestones)
    if (
      milestone.status === 'OPEN' &&
      milestone.tasks.length > 0 &&
      milestone.tasks.every((t) => t.status === 'DONE')
    )
      add({
        type: 'MILESTONE_CONFIRMATION',
        taskId: null,
        milestoneId: milestone.id,
        groupKey: `MILESTONE_CONFIRMATION:${milestone.id}`,
        ruleId: null,
        riskLevel: null,
        currentSnapshotId: null,
        recipients: new Map(managers.map((m) => [m.userId, ['MANAGER']])),
      });

  const open = await tx.alert.findMany({
    where: {
      status: 'OPEN',
      OR: [
        { task: { team: { workspaceId } } },
        { milestone: { team: { workspaceId } } },
      ],
    },
    select: {
      id: true,
      type: true,
      taskId: true,
      milestoneId: true,
      groupKey: true,
      riskLevel: true,
      currentSnapshotId: true,
      recipients: { select: { id: true, userId: true, recipientLabels: true } },
    },
  });
  for (const alert of open) {
    const key = alertKey(alert);
    const target = desired.get(key);
    if (!target) {
      await tx.alert.update({
        where: { id: alert.id },
        data: { status: 'RESOLVED', resolvedAt: now, updatedAt: now },
      });
      continue;
    }
    desired.delete(key);
    if (
      alert.riskLevel !== target.riskLevel ||
      alert.currentSnapshotId !== target.currentSnapshotId
    )
      await tx.alert.update({
        where: { id: alert.id },
        data: {
          riskLevel: target.riskLevel,
          currentSnapshotId: target.currentSnapshotId,
          updatedAt: now,
        },
      });
    // S11: mức tăng là tình huống mới nên người đã đọc thấy lại là chưa đọc; đổi snapshot mà không tăng mức thì không (C53-RV04).
    if (rank(target.riskLevel) > rank(alert.riskLevel))
      await tx.alertRecipient.updateMany({
        where: { alertId: alert.id },
        data: { readAt: null },
      });
    // Người nhận theo A/R/Manager hiện tại; readAt của người còn nhận được giữ nguyên.
    for (const row of alert.recipients) {
      const labels = target.recipients.get(row.userId);
      if (!labels) await tx.alertRecipient.delete({ where: { id: row.id } });
      else if (labels.join() !== row.recipientLabels.join())
        await tx.alertRecipient.update({
          where: { id: row.id },
          data: { recipientLabels: labels },
        });
      target.recipients.delete(row.userId);
    }
    if (target.recipients.size > 0)
      await tx.alertRecipient.createMany({
        data: [...target.recipients].map(([userId, recipientLabels]) => ({
          alertId: alert.id,
          userId,
          recipientLabels,
          createdAt: now,
        })),
      });
  }
  for (const target of desired.values())
    await tx.alert.create({
      data: {
        taskId: target.taskId,
        milestoneId: target.milestoneId,
        currentSnapshotId: target.currentSnapshotId,
        type: target.type,
        groupKey: target.groupKey,
        ruleId: target.ruleId,
        riskLevel: target.riskLevel,
        status: 'OPEN',
        openedAt: now,
        createdAt: now,
        updatedAt: now,
        recipients: {
          createMany: {
            data: [...target.recipients].map(([userId, recipientLabels]) => ({
              userId,
              recipientLabels,
              createdAt: now,
            })),
          },
        },
      },
    });
}
