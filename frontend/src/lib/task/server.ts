import { cookies } from "next/headers";
import { WORKSPACE_COOKIE, accessToken } from "@/lib/auth/server";
import { taskBackendRequest } from "./backend";
import type { Task, TaskListQuery, TaskPage } from "./contract";
import { TaskApiError } from "./errors";
import {
  isUuid,
  parseTaskListQuery,
  taskListQueryToSearchParams,
  validateRequiredPeopleInput,
  validateTaskCreateInput,
  validateTaskUpdateInput,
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

async function workspaceCookie(): Promise<string | undefined> {
  return (await cookies()).get(WORKSPACE_COOKIE)?.value;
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

function requireTaskId(taskId: string): string {
  if (!isUuid(taskId)) {
    throw new TaskApiError(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { fields: { taskId: ["taskId phải có định dạng UUID hợp lệ."] } },
    );
  }
  return taskId;
}

/**
 * Dùng cho Route Handler GET /api/tasks. workspaceId lấy từ query hoặc cookie
 * workspace đang chọn; mọi bộ lọc được kiểm tra trước khi chuyển tiếp.
 */
export async function listTasksFromSearchParamsServer(
  params: URLSearchParams,
): Promise<TaskPage> {
  const token = await requireToken();
  const fallbackWorkspaceId = await workspaceCookie();
  const query = unwrap(parseTaskListQuery(params, fallbackWorkspaceId));
  const search = taskListQueryToSearchParams(query);
  return taskBackendRequest<TaskPage>(`/tasks?${search.toString()}`, { token });
}

/** Dùng cho Server Component; cùng contract và validation với proxy. */
export async function listTasksServer(
  query: TaskListQuery = {},
): Promise<TaskPage> {
  const token = await requireToken();
  const fallbackWorkspaceId = await workspaceCookie();
  const params = taskListQueryToSearchParams(query);
  const validated = unwrap(parseTaskListQuery(params, fallbackWorkspaceId));
  const search = taskListQueryToSearchParams(validated);
  return taskBackendRequest<TaskPage>(`/tasks?${search.toString()}`, { token });
}

export async function getTaskServer(taskId: string): Promise<Task> {
  const token = await requireToken();
  const id = requireTaskId(taskId);
  return taskBackendRequest<Task>(`/tasks/${encodeURIComponent(id)}`, {
    token,
  });
}

export async function createTaskServer(input: unknown): Promise<Task> {
  const token = await requireToken();
  const body = unwrap(validateTaskCreateInput(input));
  return taskBackendRequest<Task>("/tasks", { method: "POST", body, token });
}

export async function updateTaskServer(
  taskId: string,
  input: unknown,
): Promise<Task> {
  const token = await requireToken();
  const id = requireTaskId(taskId);
  const body = unwrap(validateTaskUpdateInput(input));
  return taskBackendRequest<Task>(`/tasks/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
    token,
  });
}

export async function updateTaskRequiredPeopleServer(
  taskId: string,
  input: unknown,
): Promise<Task> {
  const token = await requireToken();
  const id = requireTaskId(taskId);
  const body = unwrap(validateRequiredPeopleInput(input));
  return taskBackendRequest<Task>(
    `/tasks/${encodeURIComponent(id)}/required-people`,
    { method: "PATCH", body, token },
  );
}
