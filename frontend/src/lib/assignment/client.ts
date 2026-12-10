import { validatePage } from "./pagination";
import type { Task } from "@/lib/task/contract";
import type {
  Assignment,
  AssignmentListQuery,
  AssignmentPage,
  AssignmentRespondInput,
  DirectAssignmentCreateInput,
  ManagerEndAssignmentInput,
  MyAssignmentListQuery,
  MyOpenWorkRequestListQuery,
  OpenWorkApplyInput,
  OpenWorkApproveInput,
  OpenWorkApproveResult,
  OpenWorkEligibility,
  OpenWorkRejectInput,
  OpenWorkRequest,
  OpenWorkRequestListQuery,
  OpenWorkRequestPage,
  OpenWorkVersionInput,
  TaskRolePatchInput,
  WorkspaceOpenWorkRequestListQuery,
} from "./contract";
import { readTaskResponse } from "./errors";
import {
  assignmentListQueryToSearchParams,
  myAssignmentListQueryToSearchParams,
  myOpenWorkRequestListQueryToSearchParams,
  openWorkRequestListQueryToSearchParams,
  workspaceOpenWorkRequestListQueryToSearchParams,
} from "./validation";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...init?.headers,
    },
  });
  return readTaskResponse<T>(response);
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

function withQuery(path: string, params: URLSearchParams): string {
  const suffix = params.toString();
  return suffix ? `${path}?${suffix}` : path;
}

// --- Assignments -----------------------------------------------------------

export function listMyAssignments(
  query: MyAssignmentListQuery = {},
): Promise<AssignmentPage> {
  return request<AssignmentPage>(
    withQuery("/api/assignments", myAssignmentListQueryToSearchParams(query)),
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export function listTaskAssignments(
  taskId: string,
  query: AssignmentListQuery = {},
): Promise<AssignmentPage> {
  return request<AssignmentPage>(
    withQuery(
      `/api/tasks/${enc(taskId)}/assignments`,
      assignmentListQueryToSearchParams(query),
    ),
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export function createDirectAssignments(
  taskId: string,
  input: DirectAssignmentCreateInput,
): Promise<Assignment[]> {
  return request<Assignment[]>(
    `/api/tasks/${enc(taskId)}/direct-assignments`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function respondToAssignment(
  assignmentId: string,
  input: AssignmentRespondInput,
): Promise<Assignment> {
  return request<Assignment>(
    `/api/assignments/${enc(assignmentId)}/respond`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function managerEndAssignment(
  assignmentId: string,
  input: ManagerEndAssignmentInput,
): Promise<Assignment> {
  return request<Assignment>(
    `/api/assignments/${enc(assignmentId)}/manager-end`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function updateAssignmentTaskRole(
  assignmentId: string,
  input: TaskRolePatchInput,
): Promise<Assignment> {
  return request<Assignment>(
    `/api/assignments/${enc(assignmentId)}/task-role`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

// --- Open Work -------------------------------------------------------------

export function openWorkRegistration(
  taskId: string,
  input: OpenWorkVersionInput,
): Promise<Task> {
  return request<Task>(`/api/tasks/${enc(taskId)}/open-work/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function closeOpenWorkRegistration(
  taskId: string,
  input: OpenWorkVersionInput,
): Promise<Task> {
  return request<Task>(`/api/tasks/${enc(taskId)}/open-work/close`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function checkOpenWorkEligibility(
  taskId: string,
): Promise<OpenWorkEligibility> {
  return request<OpenWorkEligibility>(
    `/api/tasks/${enc(taskId)}/open-work/eligibility`,
  );
}

export function listTaskOpenWorkRequests(
  taskId: string,
  query: OpenWorkRequestListQuery = {},
): Promise<OpenWorkRequestPage> {
  return request<OpenWorkRequestPage>(
    withQuery(
      `/api/tasks/${enc(taskId)}/open-work/requests`,
      openWorkRequestListQueryToSearchParams(query),
    ),
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export function createOpenWorkRequest(
  taskId: string,
  input: OpenWorkApplyInput,
): Promise<OpenWorkRequest> {
  return request<OpenWorkRequest>(
    `/api/tasks/${enc(taskId)}/open-work/requests`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function listMyOpenWorkRequests(
  query: MyOpenWorkRequestListQuery = {},
): Promise<OpenWorkRequestPage> {
  return request<OpenWorkRequestPage>(
    withQuery(
      "/api/open-work-requests",
      myOpenWorkRequestListQueryToSearchParams(query),
    ),
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export function listWorkspaceOpenWorkRequests(
  workspaceId: string,
  query: WorkspaceOpenWorkRequestListQuery = {},
): Promise<OpenWorkRequestPage> {
  return request<OpenWorkRequestPage>(
    withQuery(
      `/api/workspaces/${enc(workspaceId)}/open-work-requests`,
      workspaceOpenWorkRequestListQueryToSearchParams(query),
    ),
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export function withdrawOpenWorkRequest(
  requestId: string,
): Promise<OpenWorkRequest> {
  return request<OpenWorkRequest>(
    `/api/open-work-requests/${enc(requestId)}/withdraw`,
    { method: "POST" },
  );
}

export function approveOpenWorkRequest(
  requestId: string,
  input: OpenWorkApproveInput,
): Promise<OpenWorkApproveResult> {
  return request<OpenWorkApproveResult>(
    `/api/open-work-requests/${enc(requestId)}/approve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function rejectOpenWorkRequest(
  requestId: string,
  input: OpenWorkRejectInput,
): Promise<OpenWorkRequest> {
  return request<OpenWorkRequest>(
    `/api/open-work-requests/${enc(requestId)}/reject`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}
