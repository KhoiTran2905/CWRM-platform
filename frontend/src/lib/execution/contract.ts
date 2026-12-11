/**
 * Kiểu dữ liệu của WP-036 (CWRM-52) theo OpenAPI: progress, effort,
 * blocker, comment, Work Update và dependency Finish-to-Start.
 */
import type { Assignment } from "@/lib/assignment/contract";
import type { Task } from "@/lib/task/contract";

export const EXECUTION_ACTIONS = [
  "progress",
  "intervention",
  "blocker",
  "resolve",
  "comment",
  "work-update",
  "dependency",
  "dependency-remove",
  "block",
  "unblock",
  "effort",
  "remaining",
] as const;
export type ExecutionAction = (typeof EXECUTION_ACTIONS)[number];

export type ExecutionListKind =
  | "progress"
  | "blockers"
  | "comments"
  | "work-updates"
  | "dependencies";

export interface ProgressUpdate {
  id: string;
  taskId: string;
  authorUserId: string;
  progress: number;
  note: string | null;
  createdAt: string;
}

export interface ProgressUpdateResult {
  update: ProgressUpdate | null;
  task: Task;
}

export interface ManagerIntervention {
  id: string;
  taskId: string;
  actorUserId: string;
  reason: string;
  progressBefore: number;
  progressAfter: number;
  effortActualHoursBefore: number | null;
  effortActualHoursAfter: number | null;
  createdAt: string;
}

export interface ManagerInterventionResult {
  intervention: ManagerIntervention;
  task: Task;
}

export type BlockerStatus = "OPEN" | "RESOLVED";

export interface Blocker {
  id: string;
  taskId: string;
  assignmentId: string;
  reportedByUserId: string;
  cause: string;
  impact: string;
  status: BlockerStatus;
  openedAt: string;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  resolutionNote: string | null;
}

export interface BlockerResult {
  blocker: Blocker;
  task: Task;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorUserId: string;
  body: string;
  createdAt: string;
}

export interface WorkUpdate {
  id: string;
  taskId: string;
  authorUserId: string;
  assignmentId: string | null;
  content: string;
  outputUrl: string | null;
  createdAt: string;
}

export type DependencyType = "FINISH_TO_START";

export interface TaskDependency {
  id: string;
  predecessorTaskId: string;
  successorTaskId: string;
  dependencyType: DependencyType;
}

export type ExecutionMutationResult =
  | ProgressUpdateResult
  | ManagerInterventionResult
  | BlockerResult
  | TaskComment
  | WorkUpdate
  | TaskDependency
  | Task
  | Assignment
  | undefined;
