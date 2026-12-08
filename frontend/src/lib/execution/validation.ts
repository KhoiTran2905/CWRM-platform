import type { Assignment } from "@/lib/assignment/contract";
import type { Task } from "@/lib/task/contract";
import { TaskApiError } from "@/lib/task/errors";
import type {
  Blocker,
  BlockerResult,
  ExecutionAction,
  ManagerInterventionResult,
  ProgressUpdate,
  ProgressUpdateResult,
  TaskComment,
  TaskDependency,
  WorkUpdate,
} from "./contract";

export const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function invalid(): never {
  throw new TaskApiError(
    400,
    "VALIDATION_ERROR",
    "Kiểm tra phiên bản và các trường đã nhập.",
  );
}

function badResponse(): never {
  throw new TaskApiError(
    502,
    "INVALID_API_RESPONSE",
    "Phản hồi thao tác không hợp lệ.",
  );
}

const KEYS: Record<ExecutionAction, string[]> = {
  progress: ["progress", "note", "expectedVersion"],
  intervention: ["reason", "expectedVersion", "progress", "effortActualHours"],
  blocker: ["cause", "impact"],
  resolve: ["resolutionNote"],
  comment: ["body"],
  "work-update": ["content", "outputUrl"],
  dependency: ["predecessorTaskId", "expectedVersion"],
  "dependency-remove": ["reason"],
  block: ["reason", "expectedVersion"],
  unblock: ["reason", "expectedVersion"],
  effort: ["estimateHours", "expectedVersion"],
  remaining: ["remainingEffortHours", "expectedVersion", "reason"],
};

/**
 * Kiểm tra và làm sạch payload của WP-036 trước khi chuyển tiếp backend.
 * Không tự đoán giá trị thiếu và không cho phép khóa lạ lọt qua proxy.
 */
export function executionPayload(
  action: ExecutionAction,
  value: unknown,
): Record<string, unknown> {
  if (!KEYS[action]) invalid();
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => !KEYS[action].includes(key))) invalid();

  const out: Record<string, unknown> = {};
  const version = () => {
    if (
      !Number.isSafeInteger(body.expectedVersion) ||
      Number(body.expectedVersion) < 1
    )
      invalid();
    out.expectedVersion = body.expectedVersion;
  };
  const text = (key: string, max: number, required = false): string | undefined => {
    const raw = body[key];
    if (raw === undefined) {
      if (required) invalid();
      return undefined;
    }
    if (typeof raw !== "string") return invalid();
    const trimmed = raw.trim();
    if (!trimmed || Array.from(trimmed).length > max) return invalid();
    return trimmed;
  };
  const integer = (key: string, min: number, max: number, required: boolean): number | undefined => {
    const raw = body[key];
    if (raw === undefined) {
      if (required) invalid();
      return undefined;
    }
    if (!Number.isSafeInteger(raw) || Number(raw) < min || Number(raw) > max) return invalid();
    return raw as number;
  };
  const hours = (key: string, required: boolean): number | null | undefined => {
    const raw = body[key];
    if (raw === undefined) {
      if (required) invalid();
      return undefined;
    }
    if (raw === null) return null;
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return invalid();
    return raw;
  };

  if (action === "progress") {
    version();
    out.progress = integer("progress", 0, 100, true);
    const note = text("note", 2000);
    if (note !== undefined) out.note = note;
  }
  if (action === "intervention") {
    version();
    out.reason = text("reason", 10000, true);
    const progress = integer("progress", 0, 100, false);
    const actual = hours("effortActualHours", false);
    if (progress === undefined && actual === undefined)
      invalid();
    if (progress !== undefined) out.progress = progress;
    if (actual !== undefined) {
      if (actual === null) invalid();
      out.effortActualHours = actual;
    }
  }
  if (action === "blocker") {
    out.cause = text("cause", 10000, true);
    out.impact = text("impact", 10000, true);
  }
  if (action === "resolve") {
    const note = text("resolutionNote", 1000);
    if (note !== undefined) out.resolutionNote = note;
  }
  if (action === "comment") {
    out.body = text("body", 5000, true);
  }
  if (action === "work-update") {
    out.content = text("content", 10000, true);
    const url = text("outputUrl", 2048);
    if (url !== undefined) {
      try {
        const parsed = new URL(url);
        if (!["http:", "https:"].includes(parsed.protocol)) invalid();
      } catch {
        invalid();
      }
      out.outputUrl = url;
    }
  }
  if (action === "dependency") {
    if (!uuid(body.predecessorTaskId)) invalid();
    version();
    out.predecessorTaskId = body.predecessorTaskId;
  }
  if (action === "dependency-remove") {
    out.reason = text("reason", 10000, true);
  }
  if (action === "block") {
    version();
    out.reason = text("reason", 10000, true);
  }
  if (action === "unblock") {
    version();
    const reason = text("reason", 10000);
    if (reason !== undefined) out.reason = reason;
  }
  if (action === "effort") {
    version();
    out.estimateHours = hours("estimateHours", true);
  }
  if (action === "remaining") {
    version();
    out.remainingEffortHours = hours("remainingEffortHours", true);
    const reason = text("reason", 10000);
    if (reason !== undefined) out.reason = reason;
  }
  return out;
}

// --- Response validation ---------------------------------------------------

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) badResponse();
  return value as Record<string, unknown>;
}
function requiredText(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) badResponse();
  return value;
}
function nullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") badResponse();
  return value;
}
function integer(value: unknown, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max)
    badResponse();
  return value as number;
}
function nullableHours(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    badResponse();
  return value;
}
function timestamp(value: unknown): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) badResponse();
  return value;
}
function taskRef(value: unknown): Task {
  const raw = object(value);
  requiredText(raw.id);
  integer(raw.version, 1, Number.MAX_SAFE_INTEGER);
  return raw as unknown as Task;
}
function assignmentRef(value: unknown): Assignment {
  const raw = object(value);
  requiredText(raw.id);
  integer(raw.version, 1, Number.MAX_SAFE_INTEGER);
  return raw as unknown as Assignment;
}

export function validateProgressUpdate(value: unknown): ProgressUpdate {
  const raw = object(value);
  return {
    id: requiredText(raw.id),
    taskId: requiredText(raw.taskId),
    authorUserId: requiredText(raw.authorUserId),
    progress: integer(raw.progress, 0, 100),
    note: nullableText(raw.note),
    createdAt: timestamp(raw.createdAt),
  };
}

export function validateProgressResult(value: unknown): ProgressUpdateResult {
  const raw = object(value);
  const update = raw.update === null || raw.update === undefined
    ? null
    : validateProgressUpdate(raw.update);
  return { update, task: taskRef(raw.task) };
}

export function validateInterventionResult(value: unknown): ManagerInterventionResult {
  const raw = object(value);
  const intervention = object(raw.intervention);
  return {
    intervention: {
      id: requiredText(intervention.id),
      taskId: requiredText(intervention.taskId),
      actorUserId: requiredText(intervention.actorUserId),
      reason: requiredText(intervention.reason),
      progressBefore: integer(intervention.progressBefore, 0, 100),
      progressAfter: integer(intervention.progressAfter, 0, 100),
      effortActualHoursBefore: nullableHours(intervention.effortActualHoursBefore),
      effortActualHoursAfter: nullableHours(intervention.effortActualHoursAfter),
      createdAt: timestamp(intervention.createdAt),
    },
    task: taskRef(raw.task),
  };
}

export function validateBlocker(value: unknown): Blocker {
  const raw = object(value);
  const status = raw.status;
  if (status !== "OPEN" && status !== "RESOLVED") badResponse();
  return {
    id: requiredText(raw.id),
    taskId: requiredText(raw.taskId),
    assignmentId: requiredText(raw.assignmentId),
    reportedByUserId: requiredText(raw.reportedByUserId),
    cause: requiredText(raw.cause),
    impact: requiredText(raw.impact),
    status,
    openedAt: timestamp(raw.openedAt),
    resolvedAt: raw.resolvedAt == null ? null : timestamp(raw.resolvedAt),
    resolvedByUserId: nullableText(raw.resolvedByUserId),
    resolutionNote: nullableText(raw.resolutionNote),
  };
}

export function validateBlockerResult(value: unknown): BlockerResult {
  const raw = object(value);
  return { blocker: validateBlocker(raw.blocker), task: taskRef(raw.task) };
}

export function validateTaskComment(value: unknown): TaskComment {
  const raw = object(value);
  return {
    id: requiredText(raw.id),
    taskId: requiredText(raw.taskId),
    authorUserId: requiredText(raw.authorUserId),
    body: requiredText(raw.body),
    createdAt: timestamp(raw.createdAt),
  };
}

export function validateWorkUpdate(value: unknown): WorkUpdate {
  const raw = object(value);
  return {
    id: requiredText(raw.id),
    taskId: requiredText(raw.taskId),
    authorUserId: requiredText(raw.authorUserId),
    assignmentId: nullableText(raw.assignmentId),
    content: requiredText(raw.content),
    outputUrl: nullableText(raw.outputUrl),
    createdAt: timestamp(raw.createdAt),
  };
}

export function validateTaskDependency(value: unknown): TaskDependency {
  const raw = object(value);
  if (raw.dependencyType !== "FINISH_TO_START") badResponse();
  return {
    id: requiredText(raw.id),
    predecessorTaskId: requiredText(raw.predecessorTaskId),
    successorTaskId: requiredText(raw.successorTaskId),
    dependencyType: "FINISH_TO_START",
  };
}

export { taskRef, assignmentRef };
