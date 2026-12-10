import type { Prisma } from '../generated/prisma/client.js';
import {
  redactEvidence,
  type RiskViewer,
  visibilityKeys,
} from './risk-redaction.js';
import { latestSnapshotIds } from './risk-snapshot.service.js';

export interface R09Horizon {
  subjectUserId: string;
  horizonAt: string;
  /** null khi R09 chưa đánh giá được ở mốc này (thiếu capacity hoặc remaining effort). */
  approvedWeeklyHours: number | null;
  availableHours: number | null;
  cumulativeRemainingHours: number | null;
  workloadRatioPercent: number | null;
  /** Task đang kích hoạt R09 ở mốc này. */
  taskIds: Set<string>;
}

/**
 * Workload R09 theo từng R và từng mốc deadline chưa qua, lấy từ snapshot mới nhất của các task chưa DONE.
 * Evidence đi qua redactEvidence: Member chỉ nhận mốc của chính mình, nhóm không rõ người thì bỏ (C53-RV01).
 * Nhiều task cùng chứa một mốc thì snapshot đánh giá sau cùng quyết định số liệu.
 */
export async function r09Horizons(
  db: Prisma.TransactionClient,
  taskIds: string[],
  viewer: RiskViewer,
  now: Date,
): Promise<R09Horizon[]> {
  const snapshots = await db.riskSnapshot.findMany({
    where: {
      id: { in: await latestSnapshotIds(db, taskIds) },
      task: { status: { not: 'DONE' } },
    },
    orderBy: { evaluatedAt: 'asc' },
    select: {
      taskId: true,
      triggeredRules: true,
      evidence: {
        where: { ruleId: 'R09' },
        select: { ruleId: true, groupKey: true, field: true, value: true },
      },
      gaps: { select: { subjectUserId: true, horizonAt: true } },
    },
  });
  const horizons = new Map<string, R09Horizon>();
  const put = (
    taskId: string | null,
    subjectUserId: string,
    horizonAt: string,
    values: Record<string, unknown>,
  ) => {
    if (Date.parse(horizonAt) <= now.getTime()) return;
    if (!viewer.isManager && subjectUserId !== viewer.userId) return;
    const key = `${subjectUserId}|${horizonAt}`;
    const tasks = horizons.get(key)?.taskIds ?? new Set<string>();
    if (taskId) tasks.add(taskId);
    const number = (field: string) =>
      typeof values[field] === 'number' ? values[field] : null;
    horizons.set(key, {
      subjectUserId,
      horizonAt,
      approvedWeeklyHours: number('approvedWeeklyHours'),
      availableHours: number('availableHours'),
      cumulativeRemainingHours: number('cumulativeRemainingHours'),
      workloadRatioPercent: number('workloadRatioPercent'),
      taskIds: tasks,
    });
  };
  for (const snapshot of snapshots) {
    const groups = new Map<string, Record<string, unknown>>();
    for (const row of redactEvidence(
      snapshot.taskId,
      snapshot.evidence,
      viewer,
    )) {
      if (
        row.visibilityKey === visibilityKeys.workloadUnscoped(snapshot.taskId)
      )
        continue;
      groups.set(row.groupKey!, {
        ...groups.get(row.groupKey!),
        [row.field]: row.value,
      });
    }
    for (const values of groups.values())
      if (
        typeof values.subjectUserId === 'string' &&
        typeof values.horizonAt === 'string'
      )
        put(
          snapshot.triggeredRules.includes('R09') ? snapshot.taskId : null,
          values.subjectUserId,
          values.horizonAt,
          values,
        );
    for (const gap of snapshot.gaps)
      if (gap.subjectUserId && gap.horizonAt)
        put(null, gap.subjectUserId, gap.horizonAt.toISOString(), {});
  }
  return [...horizons.values()].sort(
    (a, b) =>
      a.horizonAt.localeCompare(b.horizonAt) ||
      a.subjectUserId.localeCompare(b.subjectUserId),
  );
}
