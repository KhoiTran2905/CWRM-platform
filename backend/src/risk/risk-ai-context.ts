import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Prisma } from '../generated/prisma/client.js';
import {
  RiskSnapshotService,
  sortedEvidence,
} from './risk-snapshot.service.js';
import { redactEvidence, visibilityKeys } from './risk-redaction.js';

/*
 * Các kiểu dưới đây trùng hình dạng với AiCallerScope/AiContext/AiContextPort của PR #21 (CWRM-46,
 * backend/src/ai/ai-context.port.ts). Khi #21 vào main, AiModule bind:
 *   { provide: AI_CONTEXT, useExisting: RiskAiContext }  (import RiskModule)
 * TypeScript kiểm tương thích theo cấu trúc; shortcut: không import chéo khi #21 chưa merge, xóa bản sao kiểu sau khi ghép.
 */
export interface RiskAiCallerScope {
  workspaceId: string;
  taskId: string;
  teamId: string;
  userId: string;
  role: 'MANAGER' | 'MEMBER';
  taskVersion: number;
}

export interface RiskAiEvidence {
  id: string;
  provenance: 'TASK_FACT' | 'SNAPSHOT_EVIDENCE';
  source: 'task' | 'evaluation' | 'rule' | 'impact';
  ruleId?: string;
  field: string;
  value: string | number | boolean | null;
  unit?: string | null;
  groupId?: string | null;
  visibilityKey: string;
}

export interface RiskAiContextResult {
  snapshotId: string | null;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  visibilityKey: string;
  evidence: readonly RiskAiEvidence[];
}

type Role = 'MANAGER' | 'MEMBER';

/** Adapter AiContextPort: dữ kiện task + evidence snapshot hiện hành, đã lọc theo quyền hiện tại của người gọi. */
@Injectable()
export class RiskAiContext {
  constructor(private readonly snapshots: RiskSnapshotService) {}

  async readCurrent(
    tx: Prisma.TransactionClient,
    scope: RiskAiCallerScope,
  ): Promise<RiskAiContextResult | null> {
    const role = await taskAccessRole(tx, scope);
    if (!role) return null;
    const task = await tx.task.findUniqueOrThrow({
      where: { id: scope.taskId },
      select: {
        status: true,
        progress: true,
        deadlineAt: true,
        priority: true,
        deadlineType: true,
      },
    });
    const taskKey = visibilityKeys.task(scope.taskId);
    const facts: RiskAiEvidence[] = (
      [
        ['status', task.status],
        ['progress', task.progress],
        ['deadlineAt', task.deadlineAt.toISOString()],
        ['priority', task.priority],
        ['deadlineType', task.deadlineType],
      ] as const
    ).map(([field, value]) => ({
      id: `task-${field}`,
      provenance: 'TASK_FACT',
      source: 'task',
      field,
      value,
      visibilityKey: taskKey,
    }));
    const state = await this.snapshots.currentState(
      tx,
      scope.taskId,
      scope.workspaceId,
    );
    // Snapshot cũ hoặc lần đánh giá lỗi không được trình bày như risk hiện hành.
    if (!state.snapshot || !state.isCurrent)
      return {
        snapshotId: null,
        riskLevel: null,
        visibilityKey: taskKey,
        evidence: facts,
      };
    const viewer = { userId: scope.userId, isManager: role === 'MANAGER' };
    const evidence = redactEvidence(
      scope.taskId,
      sortedEvidence(state.snapshot),
      viewer,
    ).map((e): RiskAiEvidence => ({
      id: e.evidenceKey,
      provenance: 'SNAPSHOT_EVIDENCE',
      source: e.source as RiskAiEvidence['source'],
      ...(e.ruleId ? { ruleId: e.ruleId } : {}),
      field: e.field,
      value: e.value as RiskAiEvidence['value'],
      unit: e.unit,
      groupId: e.groupKey,
      visibilityKey: e.visibilityKey,
    }));
    return {
      snapshotId: state.snapshot.id,
      riskLevel: state.snapshot.riskLevel as RiskAiContextResult['riskLevel'],
      visibilityKey: taskKey,
      evidence: [...facts, ...evidence],
    };
  }

  async readVisibleKeys(
    tx: Prisma.TransactionClient,
    scope: RiskAiCallerScope,
    keys: readonly string[],
  ): Promise<readonly string[]> {
    const role = await taskAccessRole(tx, scope);
    if (!role) return [];
    const own = visibilityKeys;
    const workloadPrefix = own.workload(scope.taskId, '');
    return keys.filter(
      (key) =>
        key === own.task(scope.taskId) ||
        key === own.workloadAggregate(scope.taskId) ||
        key === own.workload(scope.taskId, scope.userId) ||
        (role === 'MANAGER' && key === own.workloadUnscoped(scope.taskId)) ||
        (role === 'MANAGER' &&
          key.startsWith(workloadPrefix) &&
          isUUID(key.slice(workloadPrefix.length), 'all')),
    );
  }
}

/** TASK_ACCESS hiện tại trên task của scope; scope lệch workspace hoặc team thì không có quyền. */
async function taskAccessRole(
  tx: Prisma.TransactionClient,
  scope: RiskAiCallerScope,
): Promise<Role | null> {
  const [task] = await tx.$queryRaw<
    { team_id: string; workspace_id: string }[]
  >`SELECT t.team_id, tm.workspace_id FROM tasks t JOIN teams tm ON tm.id = t.team_id WHERE t.id = ${scope.taskId}::uuid`;
  if (
    !task ||
    task.workspace_id !== scope.workspaceId ||
    task.team_id !== scope.teamId
  )
    return null;
  return lockTeamRole(tx, scope.workspaceId, scope.teamId, scope.userId);
}

/**
 * TASK_ACCESS hiện tại (cùng ngữ nghĩa WorkspacePermissionGuard): membership workspace ACTIVE; Member còn cần
 * team membership ACTIVE. Giữ FOR SHARE trên các dòng quyền tới khi commit; writer đổi role/status khóa FOR UPDATE.
 */
export async function lockTeamRole(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  teamId: string,
  userId: string,
): Promise<Role | null> {
  const [membership] = await tx.$queryRaw<{ role: Role; status: string }[]>`
    SELECT role::text AS role, status::text AS status FROM workspace_memberships
    WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId}::uuid FOR SHARE`;
  if (membership?.status !== 'ACTIVE') return null;
  if (membership.role === 'MANAGER') return 'MANAGER';
  const [team] = await tx.$queryRaw<{ status: string }[]>`
    SELECT status::text AS status FROM team_memberships
    WHERE team_id = ${teamId}::uuid AND user_id = ${userId}::uuid FOR SHARE`;
  return team?.status === 'ACTIVE' ? 'MEMBER' : null;
}
