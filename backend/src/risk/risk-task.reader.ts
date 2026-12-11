import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  TaskRiskReader,
  type TaskRiskSummary,
} from '../task/task-risk.reader.js';
import {
  latestSnapshotIds,
  RiskSnapshotService,
} from './risk-snapshot.service.js';

@Injectable()
export class RiskTaskReader extends TaskRiskReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly snapshots: RiskSnapshotService,
  ) {
    super();
  }

  async summaries(
    db: Prisma.TransactionClient,
    workspaceId: string,
    taskIds: string[],
  ): Promise<Map<string, TaskRiskSummary>> {
    const rows = await db.riskSnapshot.findMany({
      where: {
        id: { in: await latestSnapshotIds(db, taskIds) },
        task: { status: { not: 'DONE' } },
      },
      select: {
        id: true,
        taskId: true,
        riskLevel: true,
        evaluatedAt: true,
        ruleVersion: true,
        inputFingerprint: true,
        evaluationCoverage: true,
        triggeredRules: true,
        _count: { select: { gaps: true } },
      },
    });
    if (rows.length === 0) return new Map();
    const { tasks } = await this.snapshots.currentInputs(db, workspaceId);
    return new Map(
      rows.map((row) => [
        row.taskId,
        {
          snapshotId: row.id,
          riskLevel: row.riskLevel,
          evaluatedAt: row.evaluatedAt.toISOString(),
          ruleVersion: row.ruleVersion,
          isCurrent:
            row.inputFingerprint === tasks?.get(row.taskId)?.fingerprint,
          evaluationCoverage: row.evaluationCoverage,
          notEvaluatedCount: row._count.gaps,
          triggeredRules: row.triggeredRules,
        },
      ]),
    );
  }

  async taskIdsAtLevel(workspaceId: string, level: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT t.id FROM tasks t
      JOIN teams tm ON tm.id = t.team_id
      CROSS JOIN LATERAL (
        SELECT s.risk_level FROM risk_snapshots s WHERE s.task_id = t.id
        ORDER BY s.evaluated_at DESC, s.created_at DESC LIMIT 1
      ) latest
      WHERE tm.workspace_id = ${workspaceId}::uuid AND t.status <> 'DONE'
        AND latest.risk_level = ${level}`;
    return rows.map((row) => row.id);
  }
}
