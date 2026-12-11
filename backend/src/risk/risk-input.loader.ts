import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { continuousBlockerSince } from '../task/task.service.js';
import type { RiskEngineInput, TaskState } from './risk.types.js';

export const RULE_VERSION = '2.0.0';

/** Dữ liệu gốc có thể đổi kết quả của một task (Architecture §4 "Fingerprint đầu vào"); lưu vào input_context. */
export interface TaskRiskContext {
  ruleVersion: string;
  taskId: string;
  workspaceId: string;
  status: TaskState;
  progress: number;
  deadlineAt: string;
  priority: string;
  deadlineType: string;
  requiredPeople: number;
  acceptedResponsibleCount: number;
  currentInProgressSince: string | null;
  lastQualifyingActivityAt: string | null;
  lastQualifyingActivityType: string | null;
  currentReviewSince: string | null;
  openBlockerCount: number;
  openBlockerSince: string | null;
  predecessors: {
    taskId: string;
    status: TaskState;
    deadlineAt: string;
    hasOpenBlocker: boolean;
  }[];
  affectedTaskCount: number;
  milestone: null | {
    milestoneId: string;
    deadlineAt: string;
    status: string;
    totalTaskCount: number;
    doneTaskCount: number;
  };
  responsibleWorkloads: {
    subjectUserId: string;
    capacityStatus: 'NOT_DECLARED' | 'PENDING_APPROVAL' | 'APPROVED';
    approvedWeeklyHours: number | null;
    tasks: {
      taskId: string;
      status: TaskState;
      deadlineAt: string;
      remainingEffortHours: number | null;
    }[];
  }[];
}

export interface WorkspaceRisk {
  input: RiskEngineInput;
  tasks: Map<string, { context: TaskRiskContext; fingerprint: string }>;
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);
const num = (value: { toString(): string } | null) =>
  value === null ? null : Number(value.toString());
const byKey =
  <T>(key: (item: T) => string) =>
  (a: T, b: T) =>
    key(a).localeCompare(key(b));

export function fingerprintOf(context: TaskRiskContext): string {
  // Thứ tự khóa và mảng do loader dựng cố định, nên JSON.stringify là biểu diễn chuẩn.
  return (
    'sha256:' +
    createHash('sha256').update(JSON.stringify(context)).digest('hex')
  );
}

/** Đọc trạng thái đã commit của cả workspace và dựng input engine; không đọc đồng hồ, evaluatedAt do caller cấp. */
export async function loadWorkspaceRisk(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  evaluatedAt: Date,
): Promise<WorkspaceRisk> {
  const inWorkspace = { team: { workspaceId } };
  // Tuần tự: các truy vấn cùng một tx dùng chung một kết nối, chạy song song pg sẽ cảnh báo concurrent query.
  const taskRows = await tx.task.findMany({
    where: inWorkspace,
    select: {
      id: true,
      status: true,
      progress: true,
      deadlineAt: true,
      priority: true,
      deadlineType: true,
      requiredPeople: true,
      milestoneId: true,
      currentInProgressSince: true,
      lastQualifyingActivityAt: true,
      lastQualifyingActivityType: true,
      currentReviewSince: true,
      blockers: { select: { openedAt: true, resolvedAt: true } },
      predecessorLinks: { select: { predecessorTaskId: true } },
    },
  });
  const assignmentRows = await tx.assignment.findMany({
    where: { task: inWorkspace, status: 'ACCEPTED', endedAt: null },
    select: {
      id: true,
      taskId: true,
      userId: true,
      remainingEffortHours: true,
    },
  });
  const capacityRows = await tx.memberCapacity.findMany({
    where: { workspaceId },
    select: { userId: true, status: true, approvedWeeklyHours: true },
  });
  const milestoneRows = await tx.milestone.findMany({
    where: inWorkspace,
    select: {
      id: true,
      deadlineAt: true,
      status: true,
      tasks: { select: { id: true } },
    },
  });

  const tasks = new Map(taskRows.map((t) => [t.id, t]));
  const successors = new Map<string, string[]>();
  for (const t of taskRows)
    for (const { predecessorTaskId } of t.predecessorLinks)
      successors.set(predecessorTaskId, [
        ...(successors.get(predecessorTaskId) ?? []),
        t.id,
      ]);
  const affected = (taskId: string) => {
    const seen = new Set<string>();
    const stack = [...(successors.get(taskId) ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...(successors.get(id) ?? []));
    }
    return [...seen].filter((id) => tasks.get(id)?.status !== 'DONE').length;
  };
  const capacities = new Map(capacityRows.map((c) => [c.userId, c]));
  const milestones = new Map(milestoneRows.map((m) => [m.id, m]));
  const openBlockers = (t: (typeof taskRows)[number]) =>
    t.blockers.filter((b) => b.resolvedAt === null).length;

  const input: RiskEngineInput = {
    workspaceId,
    evaluatedAt: evaluatedAt.toISOString(),
    tasks: taskRows.map((t) => ({
      id: t.id,
      workspaceId,
      status: t.status,
      deadlineAt: t.deadlineAt.toISOString(),
      progress: t.progress,
      priority: t.priority,
      deadlineType: t.deadlineType,
      requiredPeople: t.requiredPeople,
      affectedTaskCount: affected(t.id),
      predecessorIds: t.predecessorLinks.map((l) => l.predecessorTaskId),
      milestoneId: t.milestoneId,
      currentInProgressSince: iso(t.currentInProgressSince),
      lastQualifyingActivityAt: iso(t.lastQualifyingActivityAt),
      currentReviewSince: iso(t.currentReviewSince),
      openBlockerSince: iso(continuousBlockerSince(t.blockers)),
    })),
    assignments: assignmentRows.map((a) => ({
      id: a.id,
      taskId: a.taskId,
      userId: a.userId,
      status: 'ACCEPTED',
      endedAt: null,
      remainingEffortHours: num(a.remainingEffortHours),
    })),
    capacities: capacityRows.map((c) => ({
      userId: c.userId,
      status: c.status,
      approvedWeeklyHours: num(c.approvedWeeklyHours),
    })),
    milestones: milestoneRows.map((m) => ({
      id: m.id,
      workspaceId,
      deadlineAt: m.deadlineAt.toISOString(),
      taskIds: m.tasks.map((t) => t.id),
    })),
  };

  const workloadOf = (userId: string) => {
    const capacity = capacities.get(userId);
    return {
      subjectUserId: userId,
      capacityStatus: capacity?.status ?? ('NOT_DECLARED' as const),
      approvedWeeklyHours: num(capacity?.approvedWeeklyHours ?? null),
      tasks: assignmentRows
        .filter((a) => a.userId === userId)
        .map((a) => {
          const task = tasks.get(a.taskId)!;
          return {
            taskId: a.taskId,
            status: task.status,
            deadlineAt: task.deadlineAt.toISOString(),
            remainingEffortHours: num(a.remainingEffortHours),
          };
        })
        .sort(byKey((w) => w.taskId)),
    };
  };

  const result = new Map<
    string,
    { context: TaskRiskContext; fingerprint: string }
  >();
  for (const engineTask of input.tasks) {
    const t = tasks.get(engineTask.id)!;
    const responsibles = [
      ...new Set(
        assignmentRows.filter((a) => a.taskId === t.id).map((a) => a.userId),
      ),
    ].sort();
    const milestone = t.milestoneId ? milestones.get(t.milestoneId) : null;
    const context: TaskRiskContext = {
      ruleVersion: RULE_VERSION,
      taskId: t.id,
      workspaceId,
      status: t.status,
      progress: t.progress,
      deadlineAt: engineTask.deadlineAt,
      priority: t.priority,
      deadlineType: t.deadlineType,
      requiredPeople: t.requiredPeople,
      acceptedResponsibleCount: responsibles.length,
      currentInProgressSince: engineTask.currentInProgressSince,
      lastQualifyingActivityAt: engineTask.lastQualifyingActivityAt,
      lastQualifyingActivityType: t.lastQualifyingActivityType,
      currentReviewSince: engineTask.currentReviewSince,
      openBlockerCount: openBlockers(t),
      openBlockerSince: engineTask.openBlockerSince,
      predecessors: engineTask.predecessorIds
        .map((id) => tasks.get(id)!)
        .map((p) => ({
          taskId: p.id,
          status: p.status,
          deadlineAt: p.deadlineAt.toISOString(),
          hasOpenBlocker: openBlockers(p) > 0,
        }))
        .sort(byKey((p) => p.taskId)),
      affectedTaskCount: engineTask.affectedTaskCount,
      milestone: milestone
        ? {
            milestoneId: milestone.id,
            deadlineAt: milestone.deadlineAt.toISOString(),
            status: milestone.status,
            totalTaskCount: milestone.tasks.length,
            doneTaskCount: milestone.tasks.filter(
              (m) => tasks.get(m.id)?.status === 'DONE',
            ).length,
          }
        : null,
      responsibleWorkloads: responsibles.map(workloadOf),
    };
    result.set(t.id, { context, fingerprint: fingerprintOf(context) });
  }
  return { input, tasks: result };
}
