import {
  collectComplete,
  type CollectedItems,
} from "@/lib/assignment/pagination";
import { readTaskResponse } from "@/lib/task/errors";
import type {
  Blocker,
  ExecutionAction,
  ExecutionListKind,
  ProgressUpdate,
  TaskComment,
  TaskDependency,
  WorkUpdate,
} from "./contract";
import { executionPayload, uuid } from "./validation";

const BASE_PATH = "/api/execution";

function enc(value: string): string {
  return encodeURIComponent(value);
}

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

function list<T>(kind: ExecutionListKind, taskId: string): Promise<CollectedItems<T>> {
  if (!uuid(taskId)) {
    return Promise.reject(new Error("Mã công việc không hợp lệ."));
  }
  return collectComplete<T>((page, pageSize) =>
    request<unknown>(`/${kind}/${enc(taskId)}?page=${page}&pageSize=${pageSize}`),
  );
}

export function listProgressUpdates(taskId: string): Promise<CollectedItems<ProgressUpdate>> {
  return list<ProgressUpdate>("progress", taskId);
}
export function listBlockers(taskId: string): Promise<CollectedItems<Blocker>> {
  return list<Blocker>("blockers", taskId);
}
export function listTaskComments(taskId: string): Promise<CollectedItems<TaskComment>> {
  return list<TaskComment>("comments", taskId);
}
export function listWorkUpdates(taskId: string): Promise<CollectedItems<WorkUpdate>> {
  return list<WorkUpdate>("work-updates", taskId);
}
export function listTaskDependencies(taskId: string): Promise<CollectedItems<TaskDependency>> {
  return list<TaskDependency>("dependencies", taskId);
}

export async function executionMutation<T = unknown>(
  action: ExecutionAction,
  id: string,
  value: unknown,
): Promise<T> {
  if (!uuid(id)) throw new Error("Mã đối tượng không hợp lệ.");
  const body = executionPayload(action, value);
  return request<T>(`/${action}/${enc(id)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function executionPatch<T = unknown>(
  action: "effort" | "remaining",
  assignmentId: string,
  value: unknown,
): Promise<T> {
  if (!uuid(assignmentId)) throw new Error("Mã phân công không hợp lệ.");
  const body = executionPayload(action, value);
  return request<T>(`/${action}/${enc(assignmentId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
