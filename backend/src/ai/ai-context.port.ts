import type { Prisma } from '../generated/prisma/client.js';

export interface AiCallerScope {
  workspaceId: string;
  taskId: string;
  teamId: string;
  userId: string;
  role: 'MANAGER' | 'MEMBER';
  taskVersion: number;
}

export interface AiEvidence {
  id: string;
  /** Snapshot evidence IDs belong to the persisted rows of the current snapshot. */
  provenance: 'TASK_FACT' | 'SNAPSHOT_EVIDENCE';
  source: 'task' | 'evaluation' | 'rule' | 'impact';
  ruleId?: string;
  field: string;
  value: string | number | boolean | null;
  unit?: string | null;
  groupId?: string | null;
  /** Stable authorization scope for the underlying fact, supplied by the adapter. */
  visibilityKey: string;
}

export interface AiContext {
  snapshotId: string | null;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  /** Authorization scope for persisted context metadata, including snapshot and risk level. */
  visibilityKey: string;
  evidence: readonly AiEvidence[];
}

export const AI_ASSIGNMENT_ACCESS = Symbol('AI_ASSIGNMENT_ACCESS');

export interface AiAssignmentAccessPort {
  /**
   * Return true only for this caller's ACCEPTED assignment with endedAt null
   * on this task/workspace. Use tx and retain a conflicting lock on the
   * selected assignment until commit. Serialize absence/replacement with the
   * Task row held FOR SHARE by AI; writers adding/replacing rows must acquire
   * Task FOR UPDATE before changing assignments. Never use cached grants.
   */
  isActiveResponsible(
    tx: Prisma.TransactionClient,
    scope: AiCallerScope,
  ): Promise<boolean>;
}

export const AI_CONTEXT = Symbol('AI_CONTEXT');

export interface AiContextPort {
  /**
   * Return current, caller-authorized, allowlisted facts and metadata, or null
   * when unavailable. A context with a null snapshot is valid if its task
   * context and visibility are known. Apply workload/identity redaction before
   * returning. Keys must be opaque server-owned scopes, stable across changes
   * in values, task versions and snapshots. Distinguish different ACL scopes,
   * such as per-subject workload and its authorized aggregate.
   *
   * Both methods use the supplied tx. Keep locks on mutable authorization
   * sources/current pointers until commit. Protect read predicates and absent
   * rows with a shared coordination lock that writers take exclusively before
   * changing those inputs. For task-owned data, AI already holds Task FOR SHARE;
   * publish/replace snapshot and visibility inputs under Task FOR UPDATE.
   * For ACL sources shared across tasks, coordinate on their own stable rows or
   * advisory keys. Follow the same lock order in both methods and their writers.
   */
  readCurrent(
    tx: Prisma.TransactionClient,
    scope: AiCallerScope,
  ): Promise<AiContext | null>;

  /**
   * Batch-check the current right to see the historical sources represented by
   * these keys. Return only keys proven visible for this scope and transaction.
   * Evaluate current ACL even if no snapshot exists or a historical fact no
   * longer appears in current evidence. Unknown, revoked or unprovable keys get
   * no grant. A valid key is never reused with broader visibility semantics.
   */
  readVisibleKeys(
    tx: Prisma.TransactionClient,
    scope: AiCallerScope,
    keys: readonly string[],
  ): Promise<readonly string[]>;
}
