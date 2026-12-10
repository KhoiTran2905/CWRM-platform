import {
  ASSIGNMENT_RESPONSE_VALUES,
  ASSIGNMENT_STATUSES,
  OPEN_WORK_BLOCKED_REASONS,
  REQUEST_STATUSES,
  type AssignmentListQuery,
  type AssignmentRespondInput,
  type AssignmentStatus,
  type DirectAssignmentCreateInput,
  type ManagerEndAssignmentInput,
  type MyAssignmentListQuery,
  type MyOpenWorkRequestListQuery,
  type OpenWorkApplyInput,
  type OpenWorkApproveInput,
  type OpenWorkBlockedReason,
  type OpenWorkRejectInput,
  type OpenWorkRequestListQuery,
  type OpenWorkVersionInput,
  type RequestStatus,
  type TaskRolePatchInput,
  type WorkspaceOpenWorkRequestListQuery,
} from "./contract";
import type { FieldErrors } from "@/lib/task/errors";

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; fields: FieldErrors };

const LOWERCASE_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function addError(fields: FieldErrors, field: string, message: string): void {
  (fields[field] ??= []).push(message);
}

function hasErrors(fields: FieldErrors): boolean {
  return Object.keys(fields).length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function characterLength(value: string): number {
  return Array.from(value).length;
}

/** UUID phải là chữ thường đúng định dạng 8-4-4-4-12. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && LOWERCASE_UUID_PATTERN.test(value);
}

function addErrorOnce(
  fields: FieldErrors,
  field: string,
  message: string,
): void {
  const existing = fields[field];
  if (existing?.includes(message)) return;
  addError(fields, field, message);
}

function rejectUnknownKeys(
  record: Record<string, unknown>,
  allowed: Set<string>,
  fields: FieldErrors,
): void {
  const unknown = Object.keys(record)
    .filter((key) => !allowed.has(key))
    .sort();
  if (unknown.length > 0) {
    addError(
      fields,
      "request",
      `Trường không được hỗ trợ: ${unknown.join(", ")}.`,
    );
  }
}

function checkQueryKeys(
  params: URLSearchParams,
  allowed: Set<string>,
  fields: FieldErrors,
): void {
  const seen = new Set<string>();
  for (const [key] of params.entries()) {
    if (!allowed.has(key)) {
      addError(
        fields,
        "request",
        `Tham số truy vấn không được hỗ trợ: ${key}.`,
      );
    }
    if (seen.has(key)) addError(fields, key, "chỉ được xuất hiện một lần.");
    seen.add(key);
  }
}

function readQueryValue(
  params: URLSearchParams,
  name: string,
): string | undefined {
  const value = params.get(name);
  if (value === null) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function readQueryInteger(
  params: URLSearchParams,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
  fields: FieldErrors,
): number {
  const value = readQueryValue(params, name);
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) {
    addError(fields, name, `${name} phải là số nguyên.`);
    return fallback;
  }
  const parsed = Number(value);
  if (parsed < minimum) {
    addError(fields, name, `${name} phải từ ${minimum} trở lên.`);
    return fallback;
  }
  if (parsed > maximum) {
    addError(fields, name, `${name} không được vượt quá ${maximum}.`);
    return fallback;
  }
  return parsed;
}

function readQueryUuid(
  params: URLSearchParams,
  name: string,
  fields: FieldErrors,
): string | undefined {
  const value = readQueryValue(params, name);
  if (value === undefined) return undefined;
  if (!isUuid(value)) {
    addError(fields, name, `${name} phải là UUID chữ thường hợp lệ.`);
    return undefined;
  }
  return value;
}

function readQueryEnum<T extends string>(
  params: URLSearchParams,
  name: string,
  allowed: readonly T[],
  fields: FieldErrors,
): T | undefined {
  const value = readQueryValue(params, name);
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) {
    addError(fields, name, `${name} không thuộc danh sách cho phép.`);
    return undefined;
  }
  return value as T;
}

function readQueryBoolean(
  params: URLSearchParams,
  name: string,
  fields: FieldErrors,
): boolean | undefined {
  const value = readQueryValue(params, name);
  if (value === undefined) return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  addError(fields, name, `${name} phải là true hoặc false.`);
  return undefined;
}

export function parseAssignmentListQuery(
  params: URLSearchParams,
  options: { allowWorkspaceId?: boolean } = {},
): ValidationResult<MyAssignmentListQuery> {
  const fields: FieldErrors = {};
  const allowed = new Set(["page", "pageSize", "status", "active"]);
  if (options.allowWorkspaceId) allowed.add("workspaceId");
  checkQueryKeys(params, allowed, fields);

  const page = readQueryInteger(params, "page", 1, 1, Number.MAX_SAFE_INTEGER, fields);
  const pageSize = readQueryInteger(params, "pageSize", 20, 1, 100, fields);
  const status = readQueryEnum<AssignmentStatus>(
    params,
    "status",
    ASSIGNMENT_STATUSES,
    fields,
  );
  const active = readQueryBoolean(params, "active", fields);
  const workspaceId = options.allowWorkspaceId
    ? readQueryUuid(params, "workspaceId", fields)
    : undefined;

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      page,
      pageSize,
      ...(status === undefined ? {} : { status }),
      ...(active === undefined ? {} : { active }),
      ...(workspaceId === undefined ? {} : { workspaceId }),
    },
  };
}

export function parseOpenWorkRequestListQuery(
  params: URLSearchParams,
  variant: "task" | "mine" | "workspace",
): ValidationResult<MyOpenWorkRequestListQuery & { teamId?: string }> {
  const fields: FieldErrors = {};
  const allowed = new Set(["page", "pageSize"]);
  if (variant !== "task") {
    allowed.add("status");
    allowed.add("taskId");
  }
  if (variant === "mine") allowed.add("workspaceId");
  if (variant === "workspace") allowed.add("teamId");
  checkQueryKeys(params, allowed, fields);

  const page = readQueryInteger(params, "page", 1, 1, Number.MAX_SAFE_INTEGER, fields);
  const pageSize = readQueryInteger(params, "pageSize", 20, 1, 100, fields);
  const status =
    variant === "task"
      ? undefined
      : readQueryEnum<RequestStatus>(
          params,
          "status",
          REQUEST_STATUSES,
          fields,
        );
  const taskId =
    variant === "task" ? undefined : readQueryUuid(params, "taskId", fields);
  const workspaceId =
    variant === "mine"
      ? readQueryUuid(params, "workspaceId", fields)
      : undefined;
  const teamId =
    variant === "workspace"
      ? readQueryUuid(params, "teamId", fields)
      : undefined;

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      page,
      pageSize,
      ...(status === undefined ? {} : { status }),
      ...(taskId === undefined ? {} : { taskId }),
      ...(workspaceId === undefined ? {} : { workspaceId }),
      ...(teamId === undefined ? {} : { teamId }),
    },
  };
}

function appendListQuery(
  params: URLSearchParams,
  query: AssignmentListQuery,
): void {
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.pageSize !== undefined) {
    params.set("pageSize", String(query.pageSize));
  }
  if (query.status !== undefined) params.set("status", query.status);
  if (query.active !== undefined) params.set("active", String(query.active));
}

export function assignmentListQueryToSearchParams(
  query: AssignmentListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  appendListQuery(params, query);
  return params;
}

export function myAssignmentListQueryToSearchParams(
  query: MyAssignmentListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  appendListQuery(params, query);
  if (query.workspaceId !== undefined) {
    params.set("workspaceId", query.workspaceId);
  }
  return params;
}

function appendRequestListQuery(
  params: URLSearchParams,
  query: OpenWorkRequestListQuery,
): void {
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.pageSize !== undefined) {
    params.set("pageSize", String(query.pageSize));
  }
  if (query.status !== undefined) params.set("status", query.status);
  if (query.taskId !== undefined) params.set("taskId", query.taskId);
}

export function openWorkRequestListQueryToSearchParams(
  query: OpenWorkRequestListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  appendRequestListQuery(params, query);
  return params;
}

export function myOpenWorkRequestListQueryToSearchParams(
  query: MyOpenWorkRequestListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  appendRequestListQuery(params, query);
  if (query.workspaceId !== undefined) {
    params.set("workspaceId", query.workspaceId);
  }
  return params;
}

export function workspaceOpenWorkRequestListQueryToSearchParams(
  query: WorkspaceOpenWorkRequestListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  appendRequestListQuery(params, query);
  if (query.teamId !== undefined) params.set("teamId", query.teamId);
  return params;
}

function readRequiredVersion(
  value: unknown,
  fields: FieldErrors,
): number | undefined {
  if (value === undefined || value === null) {
    addError(fields, "expectedVersion", "expectedVersion là bắt buộc.");
    return undefined;
  }
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > Number.MAX_SAFE_INTEGER
  ) {
    addError(
      fields,
      "expectedVersion",
      "expectedVersion phải là số nguyên từ 1 trở lên.",
    );
    return undefined;
  }
  return value;
}

function readOptionalLowercaseUuid(
  value: unknown,
  field: string,
  fields: FieldErrors,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isUuid(value)) {
    addError(fields, field, `${field} phải là UUID chữ thường hợp lệ hoặc null.`);
    return undefined;
  }
  return value;
}

function readUuidArray(
  value: unknown,
  field: string,
  fields: FieldErrors,
): string[] | undefined {
  if (value === undefined || value === null) {
    addError(fields, field, `${field} là bắt buộc.`);
    return undefined;
  }
  if (!Array.isArray(value)) {
    addError(fields, field, `${field} phải là mảng.`);
    return undefined;
  }
  if (value.length < 1) {
    addError(fields, field, `${field} cần ít nhất một người.`);
    return undefined;
  }
  const seen = new Set<string>();
  const result: string[] = [];
  let valid = true;
  for (const item of value) {
    if (!isUuid(item)) {
      addError(fields, field, `Mỗi phần tử của ${field} phải là UUID chữ thường hợp lệ.`);
      valid = false;
      continue;
    }
    if (seen.has(item)) {
      addError(fields, field, `${field} không được trùng.`);
      valid = false;
      continue;
    }
    seen.add(item);
    result.push(item);
  }
  return valid ? result : undefined;
}

function readRequiredReason(
  value: unknown,
  field: string,
  maximum: number,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined || value === null) {
    addError(fields, field, `${field} là bắt buộc.`);
    return undefined;
  }
  if (typeof value !== "string") {
    addError(fields, field, `${field} phải là chuỗi.`);
    return undefined;
  }
  const trimmed = value.trim();
  const length = characterLength(trimmed);
  if (length < 1 || length > maximum) {
    addError(
      fields,
      field,
      `${field} sau khi bỏ khoảng trắng phải dài từ 1 đến ${maximum} ký tự.`,
    );
    return undefined;
  }
  return trimmed;
}

function readOptionalDeclineReason(
  value: unknown,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    addError(fields, "reason", "reason phải là chuỗi.");
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (characterLength(trimmed) > 1000) {
    addError(fields, "reason", "reason không được vượt quá 1000 ký tự.");
    return undefined;
  }
  return trimmed;
}

function readOptionalApplyReason(
  value: unknown,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    addError(fields, "reason", "reason phải là chuỗi.");
    return undefined;
  }
  const trimmed = value.trim();
  if (characterLength(trimmed) > 1000) {
    addError(fields, "reason", "reason không được vượt quá 1000 ký tự.");
    return undefined;
  }
  return trimmed;
}

export function validateDirectAssignmentCreateInput(
  value: unknown,
): ValidationResult<DirectAssignmentCreateInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(
    value,
    new Set(["expectedVersion", "userIds", "taskRoleId"]),
    fields,
  );

  const expectedVersion = readRequiredVersion(value.expectedVersion, fields);
  const userIds = readUuidArray(value.userIds, "userIds", fields);
  const taskRoleId = readOptionalLowercaseUuid(
    value.taskRoleId,
    "taskRoleId",
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion!,
      userIds: userIds!,
      ...(taskRoleId === undefined ? {} : { taskRoleId }),
    },
  };
}

export function validateAssignmentRespondInput(
  value: unknown,
): ValidationResult<AssignmentRespondInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(
    value,
    new Set(["expectedVersion", "response", "reason"]),
    fields,
  );

  const expectedVersion = readRequiredVersion(value.expectedVersion, fields);
  const response = value.response;
  let accepted = false;
  if (
    typeof response !== "string" ||
    !ASSIGNMENT_RESPONSE_VALUES.includes(
      response as (typeof ASSIGNMENT_RESPONSE_VALUES)[number],
    )
  ) {
    addErrorOnce(
      fields,
      "response",
      "response phải là ACCEPTED hoặc DECLINED.",
    );
  } else {
    accepted = response === "ACCEPTED";
  }

  let reason: string | undefined;
  if (accepted) {
    if (value.reason !== undefined) {
      addError(
        fields,
        "reason",
        "Chỉ gửi lý do khi từ chối phân công.",
      );
    }
  } else {
    reason = readOptionalDeclineReason(value.reason, fields);
  }

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion!,
      response: response as AssignmentRespondInput["response"],
      ...(reason === undefined ? {} : { reason }),
    },
  };
}

export function validateManagerEndAssignmentInput(
  value: unknown,
): ValidationResult<ManagerEndAssignmentInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, new Set(["expectedVersion", "reason"]), fields);

  const expectedVersion = readRequiredVersion(value.expectedVersion, fields);
  const reason = readRequiredReason(value.reason, "reason", 10000, fields);

  if (hasErrors(fields)) return { ok: false, fields };

  return { ok: true, value: { expectedVersion: expectedVersion!, reason: reason! } };
}

export function validateTaskRolePatchInput(
  value: unknown,
): ValidationResult<TaskRolePatchInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(
    value,
    new Set(["expectedVersion", "taskRoleId", "reason"]),
    fields,
  );

  const expectedVersion = readRequiredVersion(value.expectedVersion, fields);
  const taskRoleId = readOptionalLowercaseUuid(
    value.taskRoleId,
    "taskRoleId",
    fields,
  );
  if (taskRoleId === undefined) {
    addError(fields, "taskRoleId", "taskRoleId là bắt buộc và có thể là null.");
  }
  const reason = readRequiredReason(value.reason, "reason", 10000, fields);

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion!,
      taskRoleId: taskRoleId!,
      reason: reason!,
    },
  };
}

export function validateOpenWorkVersionInput(
  value: unknown,
): ValidationResult<OpenWorkVersionInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, new Set(["expectedVersion"]), fields);
  const expectedVersion = readRequiredVersion(value.expectedVersion, fields);

  if (hasErrors(fields)) return { ok: false, fields };
  return { ok: true, value: { expectedVersion: expectedVersion! } };
}

export function validateOpenWorkApplyInput(
  value: unknown,
): ValidationResult<OpenWorkApplyInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, new Set(["expectedVersion", "reason"]), fields);

  const expectedVersion = readRequiredVersion(value.expectedVersion, fields);
  const reason = readOptionalApplyReason(value.reason, fields);

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion!,
      ...(reason === undefined ? {} : { reason }),
    },
  };
}

export function validateOpenWorkApproveInput(
  value: unknown,
): ValidationResult<OpenWorkApproveInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(
    value,
    new Set(["expectedVersion", "taskRoleId"]),
    fields,
  );

  const expectedVersion = readRequiredVersion(value.expectedVersion, fields);
  const taskRoleId = readOptionalLowercaseUuid(
    value.taskRoleId,
    "taskRoleId",
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion!,
      ...(taskRoleId === undefined ? {} : { taskRoleId }),
    },
  };
}

export function validateOpenWorkRejectInput(
  value: unknown,
): ValidationResult<OpenWorkRejectInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, new Set(["reason"]), fields);

  const reason = readRequiredReason(value.reason, "reason", 10000, fields);

  if (hasErrors(fields)) return { ok: false, fields };
  return { ok: true, value: { reason: reason! } };
}

export function isOpenWorkBlockedReason(
  value: unknown,
): value is OpenWorkBlockedReason {
  return (
    typeof value === "string" &&
    OPEN_WORK_BLOCKED_REASONS.includes(value as OpenWorkBlockedReason)
  );
}
