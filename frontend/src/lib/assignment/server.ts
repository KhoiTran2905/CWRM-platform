import { validatePage } from "./pagination";
import { accessToken } from "@/lib/auth/server";
import type { Task } from "@/lib/task/contract";
import { taskBackendRequest } from "@/lib/task/backend";
import { TaskApiError } from "@/lib/task/errors";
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
import {
  assignmentListQueryToSearchParams,
  isUuid,
  myAssignmentListQueryToSearchParams,
  myOpenWorkRequestListQueryToSearchParams,
  openWorkRequestListQueryToSearchParams,
  parseAssignmentListQuery,
  parseOpenWorkRequestListQuery,
  validateAssignmentRespondInput,
  validateDirectAssignmentCreateInput,
  validateManagerEndAssignmentInput,
  validateOpenWorkApplyInput,
  validateOpenWorkApproveInput,
  validateOpenWorkRejectInput,
  validateOpenWorkVersionInput,
  validateTaskRolePatchInput,
  workspaceOpenWorkRequestListQueryToSearchParams,
  type ValidationResult,
} from "./validation";

async function requireToken(): Promise<string> {
  const token = await accessToken();
  if (!token) {
    throw new TaskApiError(
      401,
      "UNAUTHENTICATED",
      "Vui lòng đăng nhập để tiếp tục.",
    );
  }
  return token;
}

function unwrap<T>(result: ValidationResult<T>): T {
  if (!result.ok) {
    throw new TaskApiError(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { fields: result.fields },
    );
  }
  return result.value;
}

function requireUuid(value: string, field: string): string {
  if (!isUuid(value)) {
    throw new TaskApiError(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { fields: { [field]: [`${field} phải là UUID chữ thường hợp lệ.`] } },
    );
  }
  return value;
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

// --- Assignments -----------------------------------------------------------

export async function listMyAssignmentsServer(
  query: MyAssignmentListQuery = {},
): Promise<AssignmentPage> {
  const token = await requireToken();
  const validated = unwrap(
    parseAssignmentListQuery(myAssignmentListQueryToSearchParams(query), {
      allowWorkspaceId: true,
    }),
  );
  const search = myAssignmentListQueryToSearchParams(validated);
  return taskBackendRequest<AssignmentPage>(
    `/assignments?${search.toString()}`,
    { token },
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export async function listTaskAssignmentsServer(
  taskId: string,
  query: AssignmentListQuery = {},
): Promise<AssignmentPage> {
  const token = await requireToken();
  const id = requireUuid(taskId, "taskId");
  const validated = unwrap(
    parseAssignmentListQuery(assignmentListQueryToSearchParams(query)),
  );
  const search = assignmentListQueryToSearchParams(validated);
  return taskBackendRequest<AssignmentPage>(
    `/tasks/${enc(id)}/assignments?${search.toString()}`,
    { token },
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export async function createDirectAssignmentsServer(
  taskId: string,
  input: unknown,
): Promise<Assignment[]> {
  const token = await requireToken();
  const id = requireUuid(taskId, "taskId");
  const body = unwrap<DirectAssignmentCreateInput>(
    validateDirectAssignmentCreateInput(input),
  );
  return taskBackendRequest<Assignment[]>(
    `/tasks/${enc(id)}/direct-assignments`,
    { method: "POST", body, token },
  );
}

export async function respondToAssignmentServer(
  assignmentId: string,
  input: unknown,
): Promise<Assignment> {
  const token = await requireToken();
  const id = requireUuid(assignmentId, "assignmentId");
  const body = unwrap<AssignmentRespondInput>(
    validateAssignmentRespondInput(input),
  );
  return taskBackendRequest<Assignment>(
    `/assignments/${enc(id)}/respond`,
    { method: "POST", body, token },
  );
}

export async function managerEndAssignmentServer(
  assignmentId: string,
  input: unknown,
): Promise<Assignment> {
  const token = await requireToken();
  const id = requireUuid(assignmentId, "assignmentId");
  const body = unwrap<ManagerEndAssignmentInput>(
    validateManagerEndAssignmentInput(input),
  );
  return taskBackendRequest<Assignment>(
    `/assignments/${enc(id)}/manager-end`,
    { method: "POST", body, token },
  );
}

export async function updateAssignmentTaskRoleServer(
  assignmentId: string,
  input: unknown,
): Promise<Assignment> {
  const token = await requireToken();
  const id = requireUuid(assignmentId, "assignmentId");
  const body = unwrap<TaskRolePatchInput>(
    validateTaskRolePatchInput(input),
  );
  return taskBackendRequest<Assignment>(
    `/assignments/${enc(id)}/task-role`,
    { method: "PATCH", body, token },
  );
}

// --- Open Work -------------------------------------------------------------

export async function openWorkRegistrationServer(
  taskId: string,
  input: unknown,
): Promise<Task> {
  const token = await requireToken();
  const id = requireUuid(taskId, "taskId");
  const body = unwrap<OpenWorkVersionInput>(
    validateOpenWorkVersionInput(input),
  );
  return taskBackendRequest<Task>(`/tasks/${enc(id)}/open-work/open`, {
    method: "POST",
    body,
    token,
  });
}

export async function closeOpenWorkRegistrationServer(
  taskId: string,
  input: unknown,
): Promise<Task> {
  const token = await requireToken();
  const id = requireUuid(taskId, "taskId");
  const body = unwrap<OpenWorkVersionInput>(
    validateOpenWorkVersionInput(input),
  );
  return taskBackendRequest<Task>(`/tasks/${enc(id)}/open-work/close`, {
    method: "POST",
    body,
    token,
  });
}

export async function checkOpenWorkEligibilityServer(
  taskId: string,
): Promise<OpenWorkEligibility> {
  const token = await requireToken();
  const id = requireUuid(taskId, "taskId");
  return taskBackendRequest<OpenWorkEligibility>(
    `/tasks/${enc(id)}/open-work/eligibility`,
    { token },
  );
}

export async function listTaskOpenWorkRequestsServer(
  taskId: string,
  query: OpenWorkRequestListQuery = {},
): Promise<OpenWorkRequestPage> {
  const token = await requireToken();
  const id = requireUuid(taskId, "taskId");
  const validated = unwrap(
    parseOpenWorkRequestListQuery(
      openWorkRequestListQueryToSearchParams(query),
      "task",
    ),
  );
  const search = openWorkRequestListQueryToSearchParams(validated);
  return taskBackendRequest<OpenWorkRequestPage>(
    `/tasks/${enc(id)}/open-work/requests?${search.toString()}`,
    { token },
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export async function createOpenWorkRequestServer(
  taskId: string,
  input: unknown,
): Promise<OpenWorkRequest> {
  const token = await requireToken();
  const id = requireUuid(taskId, "taskId");
  const body = unwrap<OpenWorkApplyInput>(
    validateOpenWorkApplyInput(input),
  );
  return taskBackendRequest<OpenWorkRequest>(
    `/tasks/${enc(id)}/open-work/requests`,
    { method: "POST", body, token },
  );
}

export async function listMyOpenWorkRequestsServer(
  query: MyOpenWorkRequestListQuery = {},
): Promise<OpenWorkRequestPage> {
  const token = await requireToken();
  const validated = unwrap(
    parseOpenWorkRequestListQuery(
      myOpenWorkRequestListQueryToSearchParams(query),
      "mine",
    ),
  );
  const search = myOpenWorkRequestListQueryToSearchParams(validated);
  return taskBackendRequest<OpenWorkRequestPage>(
    `/open-work-requests?${search.toString()}`,
    { token },
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export async function listWorkspaceOpenWorkRequestsServer(
  workspaceId: string,
  query: WorkspaceOpenWorkRequestListQuery = {},
): Promise<OpenWorkRequestPage> {
  const token = await requireToken();
  const id = requireUuid(workspaceId, "workspaceId");
  const validated = unwrap(
    parseOpenWorkRequestListQuery(
      workspaceOpenWorkRequestListQueryToSearchParams(query),
      "workspace",
    ),
  );
  const search = workspaceOpenWorkRequestListQueryToSearchParams(validated);
  return taskBackendRequest<OpenWorkRequestPage>(
    `/workspaces/${enc(id)}/open-work-requests?${search.toString()}`,
    { token },
  ).then((data) => validatePage(data, query.page, query.pageSize));
}

export async function withdrawOpenWorkRequestServer(
  requestId: string,
): Promise<OpenWorkRequest> {
  const token = await requireToken();
  const id = requireUuid(requestId, "requestId");
  return taskBackendRequest<OpenWorkRequest>(
    `/open-work-requests/${enc(id)}/withdraw`,
    { method: "POST", token },
  );
}

export async function approveOpenWorkRequestServer(
  requestId: string,
  input: unknown,
): Promise<OpenWorkApproveResult> {
  const token = await requireToken();
  const id = requireUuid(requestId, "requestId");
  const body = unwrap<OpenWorkApproveInput>(
    validateOpenWorkApproveInput(input),
  );
  return taskBackendRequest<OpenWorkApproveResult>(
    `/open-work-requests/${enc(id)}/approve`,
    { method: "POST", body, token },
  );
}

export async function rejectOpenWorkRequestServer(
  requestId: string,
  input: unknown,
): Promise<OpenWorkRequest> {
  const token = await requireToken();
  const id = requireUuid(requestId, "requestId");
  const body = unwrap<OpenWorkRejectInput>(
    validateOpenWorkRejectInput(input),
  );
  return taskBackendRequest<OpenWorkRequest>(
    `/open-work-requests/${enc(id)}/reject`,
    { method: "POST", body, token },
  );
}
