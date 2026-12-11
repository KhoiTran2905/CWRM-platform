/**
 * Kiểu dữ liệu Assignment & Open Work theo backend CWRM (WP-024A/WP-025).
 * Phản ánh đúng các trường backend trả về trong assignment.service.ts và
 * open-work.service.ts, không bổ sung dữ liệu giả.
 */

export const ASSIGNMENT_STATUSES = [
  "PENDING_ACCEPTANCE",
  "ACCEPTED",
  "DECLINED",
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const ASSIGNMENT_SOURCES = [
  "DIRECT",
  "OPEN_WORK",
  "REPLACEMENT",
] as const;
export type AssignmentSource = (typeof ASSIGNMENT_SOURCES)[number];

export const ASSIGNMENT_ENDED_REASONS = [
  "DECLINED",
  "CANCELLED_BY_MANAGER",
  "WITHDRAWN",
  "REPLACED",
  "ENDED_BY_MANAGER",
] as const;
export type AssignmentEndedReason =
  (typeof ASSIGNMENT_ENDED_REASONS)[number];

export const OPEN_WORK_STATES = [
  "NOT_OPENED",
  "OPEN",
  "TEMPORARILY_FULL",
  "CLOSED",
] as const;
export type OpenWorkState = (typeof OPEN_WORK_STATES)[number];

export const OPEN_WORK_CLOSED_REASONS = ["FILLED", "MANAGER_CLOSED"] as const;
export type OpenWorkClosedReason = (typeof OPEN_WORK_CLOSED_REASONS)[number];

export const OPEN_WORK_DECISION_REASON_CODES = [
  "FILLED",
  "MANAGER_CLOSED",
  "MANAGER_REJECTED",
] as const;
export type OpenWorkDecisionReasonCode =
  (typeof OPEN_WORK_DECISION_REASON_CODES)[number];

export const OPEN_WORK_BLOCKED_REASONS = [
  "ALREADY_RESPONSIBLE",
  "DUPLICATE_PENDING",
  "TEMPORARILY_FULL",
  "CLOSED",
  "NOT_OPENED",
  "TASK_STATUS_NOT_ALLOWED",
] as const;
export type OpenWorkBlockedReason =
  (typeof OPEN_WORK_BLOCKED_REASONS)[number];

export const REQUEST_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const ASSIGNMENT_RESPONSE_VALUES = ["ACCEPTED", "DECLINED"] as const;
export type AssignmentResponseValue =
  (typeof ASSIGNMENT_RESPONSE_VALUES)[number];

export interface Assignment {
  id: string;
  taskId: string;
  taskTitle: string;
  userId: string;
  assignedByUserId: string;
  status: AssignmentStatus;
  source: AssignmentSource;
  openWorkRequestId: string | null;
  taskRoleId: string | null;
  taskRoleName: string | null;
  replacesAssignmentId: string | null;
  respondedAt: string | null;
  responseReason: string | null;
  endedAt: string | null;
  endedByUserId: string | null;
  endedReason: AssignmentEndedReason | null;
  confirmedAt: string | null;
  effortEstimateHours: number | null;
  remainingEffortHours: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AssignmentPage {
  page: number;
  pageSize: number;
  total: number;
  items: Assignment[];
}

export interface DirectAssignmentCreateInput {
  expectedVersion: number;
  userIds: string[];
  taskRoleId?: string | null;
}

export interface AssignmentRespondInput {
  expectedVersion: number;
  response: AssignmentResponseValue;
  reason?: string;
}

export interface ManagerEndAssignmentInput {
  expectedVersion: number;
  reason: string;
}

export interface TaskRolePatchInput {
  expectedVersion: number;
  taskRoleId: string | null;
  reason: string;
}

export interface OpenWorkEligibility {
  canApply: boolean;
  blockedReason: OpenWorkBlockedReason | null;
  matchedRoleIds: string[];
  missingRoleIds: string[];
  matchedSkillIds: string[];
  missingSkillIds: string[];
}

export interface OpenWorkRequest {
  id: string;
  taskId: string;
  taskTitle: string;
  requesterUserId: string;
  status: RequestStatus;
  reason: string | null;
  decisionReasonCode: OpenWorkDecisionReasonCode | null;
  decisionReason: string | null;
  decidedByUserId: string | null;
  decidedAt: string | null;
  withdrawnAt: string | null;
  createdAt: string;
}

export interface OpenWorkRequestPage {
  page: number;
  pageSize: number;
  total: number;
  items: OpenWorkRequest[];
}

export interface OpenWorkApplyInput {
  expectedVersion: number;
  reason?: string;
}

export interface OpenWorkApproveInput {
  expectedVersion: number;
  taskRoleId?: string | null;
}

export interface OpenWorkRejectInput {
  reason: string;
}

export interface OpenWorkVersionInput {
  expectedVersion: number;
}

export interface OpenWorkApproveResult {
  request: OpenWorkRequest;
  assignment: Assignment;
}

export interface AssignmentListQuery {
  page?: number;
  pageSize?: number;
  status?: AssignmentStatus;
  active?: boolean;
}

export interface MyAssignmentListQuery extends AssignmentListQuery {
  workspaceId?: string;
}

export interface OpenWorkRequestListQuery {
  page?: number;
  pageSize?: number;
  status?: RequestStatus;
  taskId?: string;
}

export interface MyOpenWorkRequestListQuery extends OpenWorkRequestListQuery {
  workspaceId?: string;
}

export interface WorkspaceOpenWorkRequestListQuery
  extends OpenWorkRequestListQuery {
  teamId?: string;
}
