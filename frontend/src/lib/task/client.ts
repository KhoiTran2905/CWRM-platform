import type {
  RequiredPeopleInput,
  Task,
  TaskCreateInput,
  TaskListQuery,
  TaskPage,
  TaskUpdateInput,
} from "./contract";
import { readTaskResponse } from "./errors";
import { taskListQueryToSearchParams } from "./validation";

const BASE_PATH = "/api/tasks";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_PATH}${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...init?.headers,
    },
  });
  return readTaskResponse<T>(response);
}

/**
 * Client trình duyệt gọi proxy nội bộ Next.js; token vẫn nằm trong cookie
 * HttpOnly nên không bao giờ xuất hiện trong JavaScript.
 */
export function listTasks(query: TaskListQuery = {}): Promise<TaskPage> {
  const params = taskListQueryToSearchParams(query);
  const suffix = params.toString();
  return request<TaskPage>(suffix ? `?${suffix}` : "");
}

export function getTask(taskId: string): Promise<Task> {
  return request<Task>(`/${encodeURIComponent(taskId)}`);
}

export function createTask(input: TaskCreateInput): Promise<Task> {
  return request<Task>("", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function updateTask(
  taskId: string,
  input: TaskUpdateInput,
): Promise<Task> {
  return request<Task>(`/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function updateTaskRequiredPeople(
  taskId: string,
  input: RequiredPeopleInput,
): Promise<Task> {
  return request<Task>(
    `/${encodeURIComponent(taskId)}/required-people`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}
