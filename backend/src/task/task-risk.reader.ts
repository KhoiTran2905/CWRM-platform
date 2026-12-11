import type { Prisma } from '../generated/prisma/client.js';

/** TaskRiskSummary của contract. */
export interface TaskRiskSummary {
  snapshotId: string;
  riskLevel: string;
  evaluatedAt: string;
  ruleVersion: string;
  isCurrent: boolean;
  evaluationCoverage: string;
  notEvaluatedCount: number;
  triggeredRules: string[];
}

/**
 * Cổng đọc risk cho response Task (C53-RV03). Module risk hiện thực và cấp toàn cục, nên task, assignment, raci và
 * progress không phụ thuộc ngược vào risk (Architecture §3).
 */
export abstract class TaskRiskReader {
  /** Tóm tắt snapshot mới nhất theo taskId; task DONE hoặc chưa có snapshot thì không có trong kết quả. */
  abstract summaries(
    db: Prisma.TransactionClient,
    workspaceId: string,
    taskIds: string[],
  ): Promise<Map<string, TaskRiskSummary>>;

  /** Task chưa DONE có risk.riskLevel bằng level, cùng định nghĩa với summaries. */
  abstract taskIdsAtLevel(
    workspaceId: string,
    level: string,
  ): Promise<string[]>;
}
