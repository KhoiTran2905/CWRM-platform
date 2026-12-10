export const TASK_STATUSES = [
  "TO_DO",
  "IN_PROGRESS",
  "BLOCKED",
  "REVIEW",
  "DONE",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Priority = (typeof PRIORITIES)[number];
export type TaskPriority = Priority;

export const ASSIGNMENT_MODES = ["DIRECT", "OPEN_WORK"] as const;
export type AssignmentMode = (typeof ASSIGNMENT_MODES)[number];
export type TaskAssignmentMode = AssignmentMode;

export const DEADLINE_TYPES = ["FIXED", "FLEXIBLE"] as const;
export type DeadlineType = (typeof DEADLINE_TYPES)[number];
export type TaskDeadlineType = DeadlineType;

export const RISK_LEVELS = ["LOW", "MEDIUM", "HIGH"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export type TaskRiskLevel = RiskLevel;

export const OPEN_WORK_STATES = [
  "NOT_OPENED",
  "OPEN",
  "TEMPORARILY_FULL",
  "CLOSED",
] as const;
export type OpenWorkState = (typeof OPEN_WORK_STATES)[number];

export const TASK_ACTIONS = [
  "EDIT_TASK",
  "UPDATE_REQUIRED_PEOPLE",
  "TRANSFER_ACCOUNTABILITY",
  "START",
  "UPDATE_PROGRESS",
  "SUBMIT_REVIEW",
  "APPROVE",
  "RETURN",
  "BLOCK",
  "UNBLOCK",
] as const;
export type TaskAction = (typeof TASK_ACTIONS)[number] | string;

export interface AccountableUser {
  userId: string;
  displayName: string;
}

export interface ResponsibleUser {
  assignmentId: string;
  userId: string;
  displayName: string;
  taskRoleName?: string | null;
  confirmedAt?: string | null;
  effortEstimateHours?: number | null;
  remainingEffortHours?: number | null;
}

export interface TaskDependencySummary {
  taskId: string;
  title: string;
  teamId: string;
  teamName: string;
  status: TaskStatus;
  dependencyWarning?: string | null;
}

export interface TaskRiskSummary {
  snapshotId: string;
  riskLevel: RiskLevel;
  evaluatedAt: string;
  ruleVersion?: string;
  isCurrent: boolean;
}

export interface TaskOpenWork {
  state: OpenWorkState;
  closedReason?: string | null;
  acceptedCount: number;
  occupiedSlots: number;
  requiredPeople: number;
  pendingRequestCount?: number | null;
}

export interface Task {
  myPendingWithdrawal?: { id: string; assignmentId: string; version: number } | null;
  id: string;
  teamId: string;
  teamName: string;
  milestoneId?: string | null;
  milestoneName?: string | null;
  title: string;
  description: string | null;
  accountableUserId: string;
  accountableUser: AccountableUser;
  responsibleUserIds: string[];
  responsibleUsers: ResponsibleUser[];
  requiredRoleIds: string[];
  requiredSkillIds: string[];
  predecessors: TaskDependencySummary[];
  successors: TaskDependencySummary[];
  status: TaskStatus;
  assignmentMode: AssignmentMode;
  openWork?: TaskOpenWork;
  priority: Priority;
  deadlineAt: string;
  deadlineType: DeadlineType;
  effortEstimateHours: number | null;
  effortActualHours?: number | null;
  unallocatedEffortHours?: number | null;
  requiredPeople: number;
  occupiedSlots?: number;
  progress: number;
  resultText?: string | null;
  resultUrl?: string | null;
  openBlockerCount: number;
  risk?: TaskRiskSummary | null;
  availableActions?: TaskAction[];
  version: number;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskPage {
  page: number;
  pageSize: number;
  total: number;
  items: Task[];
}

export interface TaskListQuery {
  workspaceId?: string;
  page?: number;
  pageSize?: number;
  teamId?: string;
  status?: TaskStatus;
  priority?: Priority;
  riskLevel?: RiskLevel;
  assignmentMode?: AssignmentMode;
  openWorkState?: OpenWorkState;
  accountableUserId?: string;
  responsibleUserId?: string;
  deadlineBefore?: string;
  deadlineAfter?: string;
}

export interface TaskCreateInput {
  teamId: string;
  title: string;
  description?: string;
  accountableUserId: string;
  milestoneId?: string;
  priority: Priority;
  deadlineAt: string;
  deadlineType: DeadlineType;
  effortEstimateHours?: number | null;
  requiredPeople: number;
  assignmentMode: AssignmentMode;
  requiredRoleIds?: string[];
  requiredSkillIds?: string[];
}

export interface TaskUpdateInput {
  expectedVersion: number;
  title?: string;
  description?: string | null;
  milestoneId?: string | null;
  priority?: Priority;
  deadlineAt?: string;
  deadlineType?: DeadlineType;
  effortEstimateHours?: number | null;
  requiredRoleIds?: string[];
  requiredSkillIds?: string[];
  reason?: string;
}

export interface RequiredPeopleInput {
  requiredPeople: number;
  expectedVersion: number;
}

export interface TaskFormOptionItem {
  id: string;
  name: string;
}

export interface AccountableUserOption {
  teamId: string;
  userId: string;
  displayName: string;
}

export interface TaskFormOptions {
  teams: TaskFormOptionItem[];
  accountableUsers: AccountableUserOption[];
  failedTeamIds?: string[];
  teamsFailed?: boolean;
  teamsTruncated?: boolean;
  rolesFailed?: boolean;
  skillsFailed?: boolean;
  rolesTruncated?: boolean;
  skillsTruncated?: boolean;
  roles: TaskFormOptionItem[];
  skills: TaskFormOptionItem[];
}
