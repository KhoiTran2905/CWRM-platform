/**
 * Kiểu dữ liệu Task theo OpenAPI 0.3.3-draft và phần backend đã triển khai ở
 * CWRM-36 (list/create/get/update/required-people). Không bổ sung dữ liệu giả
 * cho Risk, Assignment hay Open Work: các trường đó phản ánh đúng hiện trạng
 * backend trả về (risk = null, responsibleUsers = [], openWork suy ra từ DB).
 */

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

export const ASSIGNMENT_MODES = ["DIRECT", "OPEN_WORK"] as const;
export type AssignmentMode = (typeof ASSIGNMENT_MODES)[number];

export const DEADLINE_TYPES = ["FIXED", "FLEXIBLE"] as const;
export type DeadlineType = (typeof DEADLINE_TYPES)[number];

export const RISK_LEVELS = ["LOW", "MEDIUM", "HIGH"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const OPEN_WORK_STATES = [
  "NOT_OPENED",
  "OPEN",
  "TEMPORARILY_FULL",
  "CLOSED",
] as const;
export type OpenWorkState = (typeof OPEN_WORK_STATES)[number];

export const OPEN_WORK_CLOSED_REASONS = ["FILLED", "MANAGER_CLOSED"] as const;
export type OpenWorkClosedReason = (typeof OPEN_WORK_CLOSED_REASONS)[number];

export const REQUEST_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const EVALUATION_COVERAGES = ["COMPLETE", "PARTIAL"] as const;
export type EvaluationCoverage = (typeof EVALUATION_COVERAGES)[number];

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
  "CREATE_MANAGEMENT_INTERVENTION",
  "CREATE_DIRECT_ASSIGNMENT",
  "RESPOND_TO_ASSIGNMENT",
  "END_ASSIGNMENT",
  "OPEN_OPEN_WORK",
  "CLOSE_OPEN_WORK",
  "REQUEST_OPEN_WORK",
  "WITHDRAW_OPEN_WORK_REQUEST",
  "APPROVE_OPEN_WORK_REQUEST",
  "REJECT_OPEN_WORK_REQUEST",
  "REQUEST_WITHDRAWAL",
  "CANCEL_WITHDRAWAL",
  "APPROVE_WITHDRAWAL",
  "REJECT_WITHDRAWAL",
  "CREATE_REPLACEMENT",
  "CONFIRM_ASSIGNMENT",
  "UNCONFIRM_ASSIGNMENT",
  "EDIT_CHECKLIST",
  "UPDATE_TASK_ROLE",
  "ALLOCATE_EFFORT",
  "UPDATE_REMAINING_EFFORT",
  "UPDATE_RACI_CONTACTS",
  "CREATE_BLOCKER",
  "RESOLVE_BLOCKER",
  "CREATE_WORK_UPDATE",
  "CREATE_COMMENT",
  "ADD_DEPENDENCY",
  "REMOVE_DEPENDENCY",
  "EVALUATE_RISK",
  "OPEN_AI_CHAT",
] as const;
export type TaskAction = (typeof TASK_ACTIONS)[number];

/** Giới hạn cột DECIMAL(8,2) và INTEGER của backend. */
export const MAX_EFFORT_HOURS = 999999.99;
export const MAX_REQUIRED_PEOPLE = 2147483647;

export interface AccountableUser {
  userId: string;
  displayName: string;
}

export interface ResponsibleUser {
  assignmentId: string;
  userId: string;
  displayName: string;
  taskRoleName: string | null;
  confirmedAt: string | null;
  effortEstimateHours: number | null;
  remainingEffortHours: number | null;
}

export interface TaskRiskSummary {
  snapshotId: string;
  riskLevel: RiskLevel;
  evaluatedAt: string;
  ruleVersion?: string;
  isCurrent: boolean;
  evaluationCoverage: EvaluationCoverage;
  notEvaluatedCount: number;
  triggeredRules: string[];
}

export interface TaskOpenWork {
  state: OpenWorkState;
  closedReason: OpenWorkClosedReason | null;
  acceptedCount: number;
  occupiedSlots: number;
  requiredPeople: number;
  pendingRequestCount: number | null;
}

export type DependencyWarning =
  | "PREDECESSOR_BLOCKED"
  | "PREDECESSOR_OVERDUE"
  | "PREDECESSOR_AT_RISK"
  | null;

export interface TaskDependencySummary {
  taskId: string;
  title: string;
  teamId: string;
  teamName: string;
  status: TaskStatus;
  dependencyWarning: DependencyWarning;
}

export interface Task {
  myPendingWithdrawal?: { id: string; assignmentId: string; version: number } | null;
  id: string;
  teamId: string;
  teamName: string;
  milestoneId?: string | null;
  milestoneName: string | null;
  title: string;
  description: string | null;
  accountableUserId: string;
  accountableUser: AccountableUser;
  responsibleUserIds: string[];
  responsibleUsers: ResponsibleUser[];
  consultantUserIds?: string[];
  informedUserIds?: string[];
  requiredRoleIds: string[];
  requiredSkillIds: string[];
  predecessors: TaskDependencySummary[];
  successors: TaskDependencySummary[];
  status: TaskStatus;
  assignmentMode: AssignmentMode;
  openWork: TaskOpenWork;
  priority: Priority;
  deadlineAt: string;
  deadlineType: DeadlineType;
  effortEstimateHours: number | null;
  effortActualHours: number | null;
  unallocatedEffortHours: number | null;
  requiredPeople: number;
  occupiedSlots?: number;
  progress: number;
  resultText: string | null;
  resultUrl: string | null;
  openBlockerCount: number;
  openBlockerSince: string | null;
  affectedTaskCount: number;
  risk: TaskRiskSummary | null;
  availableActions: TaskAction[];
  myRequestStatus: RequestStatus | null;
  version: number;
  startedAt: string | null;
  currentInProgressSince: string | null;
  lastQualifyingActivityAt: string | null;
  lastQualifyingActivityType: string | null;
  currentReviewSince: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskPage {
  page: number;
  pageSize: number;
  total: number;
  items: Task[];
}

/**
 * Bộ lọc của GET /tasks. riskLevel, responsibleUserId và openWorkState được
 * chuyển tiếp nguyên vẹn để backend trả 422 FILTER_NOT_AVAILABLE thay vì giả
 * lập kết quả lọc khi module nguồn chưa triển khai.
 */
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
