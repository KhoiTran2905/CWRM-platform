import {
  ASSIGNMENT_MODES,
  DEADLINE_TYPES,
  MAX_EFFORT_HOURS,
  MAX_REQUIRED_PEOPLE,
  OPEN_WORK_STATES,
  PRIORITIES,
  RISK_LEVELS,
  TASK_STATUSES,
  type AssignmentMode,
  type DeadlineType,
  type OpenWorkState,
  type Priority,
  type RequiredPeopleInput,
  type RiskLevel,
  type TaskCreateInput,
  type TaskListQuery,
  type TaskStatus,
  type TaskUpdateInput,
} from "./contract";
import type { FieldErrors } from "./errors";

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; fields: FieldErrors };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RFC3339_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

const TASK_LIST_QUERY_KEYS = new Set([
  "workspaceId",
  "page",
  "pageSize",
  "teamId",
  "status",
  "priority",
  "riskLevel",
  "assignmentMode",
  "openWorkState",
  "accountableUserId",
  "responsibleUserId",
  "deadlineBefore",
  "deadlineAfter",
]);

const TASK_CREATE_KEYS = new Set([
  "teamId",
  "title",
  "description",
  "accountableUserId",
  "milestoneId",
  "priority",
  "deadlineAt",
  "deadlineType",
  "effortEstimateHours",
  "requiredPeople",
  "assignmentMode",
  "requiredRoleIds",
  "requiredSkillIds",
]);

const TASK_UPDATE_KEYS = new Set([
  "expectedVersion",
  "title",
  "description",
  "milestoneId",
  "priority",
  "deadlineAt",
  "deadlineType",
  "effortEstimateHours",
  "requiredRoleIds",
  "requiredSkillIds",
  "reason",
]);

const REQUIRED_PEOPLE_KEYS = new Set(["requiredPeople", "expectedVersion"]);

function addError(fields: FieldErrors, field: string, message: string): void {
  (fields[field] ??= []).push(message);
}

function hasErrors(fields: FieldErrors): boolean {
  return Object.keys(fields).length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isRfc3339DateTime(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = RFC3339_PATTERN.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second, timezone] = match;
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  const hourNumber = Number(hour);
  const minuteNumber = Number(minute);
  const secondNumber = second === undefined ? 0 : Number(second);
  if (
    monthNumber < 1 ||
    monthNumber > 12 ||
    dayNumber < 1 ||
    dayNumber > 31 ||
    hourNumber > 23 ||
    minuteNumber > 59 ||
    secondNumber > 59
  ) {
    return false;
  }
  const daysInMonth = new Date(
    Date.UTC(Number(year), monthNumber, 0),
  ).getUTCDate();
  if (dayNumber > daysInMonth) return false;
  if (timezone !== "Z") {
    const offsetHour = Number(timezone.slice(1, 3));
    const offsetMinute = Number(timezone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function isEffortHours(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_EFFORT_HOURS &&
    Math.round(value * 100) / 100 === value
  );
}

function isIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function characterLength(value: string): number {
  return Array.from(value).length;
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

function readEnum<T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
  fields: FieldErrors,
): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    addError(fields, field, `${field} không thuộc danh sách cho phép.`);
    return undefined;
  }
  return value as T;
}

function readRequiredEnum<T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
  fields: FieldErrors,
): T | undefined {
  if (value === undefined || value === null) {
    addError(fields, field, `${field} là bắt buộc.`);
    return undefined;
  }
  return readEnum(value, field, allowed, fields);
}

function readRequiredUuid(
  value: unknown,
  field: string,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined || value === null) {
    addError(fields, field, `${field} là bắt buộc.`);
    return undefined;
  }
  if (!isUuid(value)) {
    addError(fields, field, `${field} phải có định dạng UUID hợp lệ.`);
    return undefined;
  }
  return value;
}

function readOptionalUuid(
  value: unknown,
  field: string,
  fields: FieldErrors,
  nullable: boolean,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) {
    if (!nullable) addError(fields, field, `${field} không được là null.`);
    return nullable ? null : undefined;
  }
  if (!isUuid(value)) {
    addError(fields, field, `${field} phải có định dạng UUID hợp lệ.`);
    return undefined;
  }
  return value;
}

function readRequiredTrimmedString(
  value: unknown,
  field: string,
  minimum: number,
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
  if (length < minimum || length > maximum) {
    addError(
      fields,
      field,
      `${field} sau khi bỏ khoảng trắng phải dài từ ${minimum} đến ${maximum} ký tự.`,
    );
    return undefined;
  }
  return trimmed;
}

function readOptionalTrimmedString(
  value: unknown,
  field: string,
  minimum: number,
  maximum: number,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined) return undefined;
  return readRequiredTrimmedString(value, field, minimum, maximum, fields);
}

function readOptionalStringLength(
  value: unknown,
  field: string,
  maximum: number,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    addError(fields, field, `${field} phải là chuỗi.`);
    return undefined;
  }
  if (characterLength(value) > maximum) {
    addError(fields, field, `${field} không được vượt quá ${maximum} ký tự.`);
    return undefined;
  }
  return value;
}

function readNullableStringLength(
  value: unknown,
  field: string,
  maximum: number,
  fields: FieldErrors,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return readOptionalStringLength(value, field, maximum, fields);
}

function readRequiredDateTime(
  value: unknown,
  field: string,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined || value === null) {
    addError(fields, field, `${field} là bắt buộc.`);
    return undefined;
  }
  if (!isRfc3339DateTime(value)) {
    addError(
      fields,
      field,
      `${field} phải là thời điểm ISO-8601 có cả giờ và múi giờ, ví dụ 2026-12-01T10:00:00Z.`,
    );
    return undefined;
  }
  return value;
}

function readOptionalDateTime(
  value: unknown,
  field: string,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined) return undefined;
  return readRequiredDateTime(value, field, fields);
}

function readRequiredInteger(
  value: unknown,
  field: string,
  minimum: number,
  maximum: number,
  fields: FieldErrors,
): number | undefined {
  if (value === undefined || value === null) {
    addError(fields, field, `${field} là bắt buộc.`);
    return undefined;
  }
  if (!isIntegerInRange(value, minimum, maximum)) {
    addError(
      fields,
      field,
      `${field} phải là số nguyên từ ${minimum} đến ${maximum}.`,
    );
    return undefined;
  }
  return value;
}

function readNullableEffort(
  value: unknown,
  field: string,
  fields: FieldErrors,
): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isEffortHours(value)) {
    addError(
      fields,
      field,
      `${field} phải là số không âm, tối đa 2 chữ số thập phân và không vượt quá ${MAX_EFFORT_HOURS}.`,
    );
    return undefined;
  }
  return value;
}

function readOptionalUuidArray(
  value: unknown,
  field: string,
  fields: FieldErrors,
): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    addError(fields, field, `${field} phải là mảng.`);
    return undefined;
  }
  const seen = new Set<string>();
  const result: string[] = [];
  let valid = true;
  for (const item of value) {
    if (!isUuid(item)) {
      addError(fields, field, `Mỗi phần tử của ${field} phải là UUID hợp lệ.`);
      valid = false;
      continue;
    }
    if (seen.has(item)) {
      addError(fields, field, `${field} không được chứa phần tử trùng.`);
      valid = false;
      continue;
    }
    seen.add(item);
    result.push(item);
  }
  return valid ? result : undefined;
}

/**
 * Kiểm tra query GET /tasks. workspaceId có thể lấy từ cookie workspace đã chọn;
 * các giá trị rỗng được coi như không truyền. Giá trị lạ bị từ chối giống
 * ValidationPipe forbidNonWhitelisted của backend.
 */
export function parseTaskListQuery(
  params: URLSearchParams,
  fallbackWorkspaceId?: string,
): ValidationResult<TaskListQuery> {
  const fields: FieldErrors = {};
  const seen = new Set<string>();
  for (const [key] of params.entries()) {
    if (!TASK_LIST_QUERY_KEYS.has(key)) {
      addError(
        fields,
        "request",
        `Tham số truy vấn không được hỗ trợ: ${key}.`,
      );
    }
    if (seen.has(key)) addError(fields, key, "chỉ được xuất hiện một lần.");
    seen.add(key);
  }

  const read = (name: string): string | undefined => {
    const value = params.get(name);
    if (value === null) return undefined;
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  };

  const readInteger = (
    name: string,
    fallback: number,
    minimum: number,
    maximum?: number,
  ): number => {
    const value = read(name);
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
    if (maximum !== undefined && parsed > maximum) {
      addError(fields, name, `${name} không được vượt quá ${maximum}.`);
      return fallback;
    }
    return parsed;
  };

  const page = readInteger("page", 1, 1);
  const pageSize = readInteger("pageSize", 20, 1, 100);

  const readUuid = (name: string): string | undefined => {
    const value = read(name);
    if (value === undefined) return undefined;
    if (!isUuid(value)) {
      addError(fields, name, `${name} phải có định dạng UUID hợp lệ.`);
      return undefined;
    }
    return value;
  };

  const explicitWorkspaceId = readUuid("workspaceId");
  const workspaceId =
    explicitWorkspaceId ?? (fallbackWorkspaceId?.trim() || undefined);
  if (!workspaceId) {
    addError(fields, "workspaceId", "workspaceId là bắt buộc.");
  } else if (!isUuid(workspaceId)) {
    addError(
      fields,
      "workspaceId",
      "workspaceId phải có định dạng UUID hợp lệ.",
    );
  }

  const readDateTime = (name: string): string | undefined => {
    const value = read(name);
    if (value === undefined) return undefined;
    if (!isRfc3339DateTime(value)) {
      addError(
        fields,
        name,
        `${name} phải là thời điểm ISO-8601 có múi giờ, ví dụ 2026-12-01T10:00:00Z.`,
      );
      return undefined;
    }
    return value;
  };

  const teamId = readUuid("teamId");
  const status = readEnum<TaskStatus>(
    read("status"),
    "status",
    TASK_STATUSES,
    fields,
  );
  const priority = readEnum<Priority>(
    read("priority"),
    "priority",
    PRIORITIES,
    fields,
  );
  const riskLevel = readEnum<RiskLevel>(
    read("riskLevel"),
    "riskLevel",
    RISK_LEVELS,
    fields,
  );
  const assignmentMode = readEnum<AssignmentMode>(
    read("assignmentMode"),
    "assignmentMode",
    ASSIGNMENT_MODES,
    fields,
  );
  const openWorkState = readEnum<OpenWorkState>(
    read("openWorkState"),
    "openWorkState",
    OPEN_WORK_STATES,
    fields,
  );
  const accountableUserId = readUuid("accountableUserId");
  const responsibleUserId = readUuid("responsibleUserId");
  const deadlineBefore = readDateTime("deadlineBefore");
  const deadlineAfter = readDateTime("deadlineAfter");

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      workspaceId: workspaceId!,
      page,
      pageSize,
      ...(teamId === undefined ? {} : { teamId }),
      ...(status === undefined ? {} : { status }),
      ...(priority === undefined ? {} : { priority }),
      ...(riskLevel === undefined ? {} : { riskLevel }),
      ...(assignmentMode === undefined ? {} : { assignmentMode }),
      ...(openWorkState === undefined ? {} : { openWorkState }),
      ...(accountableUserId === undefined ? {} : { accountableUserId }),
      ...(responsibleUserId === undefined ? {} : { responsibleUserId }),
      ...(deadlineBefore === undefined ? {} : { deadlineBefore }),
      ...(deadlineAfter === undefined ? {} : { deadlineAfter }),
    },
  };
}

export function taskListQueryToSearchParams(
  query: TaskListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  const append = (key: string, value: string | number | undefined) => {
    if (value === undefined) return;
    params.set(key, String(value));
  };
  append("workspaceId", query.workspaceId);
  append("page", query.page);
  append("pageSize", query.pageSize);
  append("teamId", query.teamId);
  append("status", query.status);
  append("priority", query.priority);
  append("riskLevel", query.riskLevel);
  append("assignmentMode", query.assignmentMode);
  append("openWorkState", query.openWorkState);
  append("accountableUserId", query.accountableUserId);
  append("responsibleUserId", query.responsibleUserId);
  append("deadlineBefore", query.deadlineBefore);
  append("deadlineAfter", query.deadlineAfter);
  return params;
}

export function validateTaskCreateInput(
  value: unknown,
): ValidationResult<TaskCreateInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, TASK_CREATE_KEYS, fields);

  const teamId = readRequiredUuid(value.teamId, "teamId", fields);
  const title = readRequiredTrimmedString(value.title, "title", 1, 200, fields);
  const description = readOptionalStringLength(
    value.description,
    "description",
    10000,
    fields,
  );
  const accountableUserId = readRequiredUuid(
    value.accountableUserId,
    "accountableUserId",
    fields,
  );
  const milestoneId = readOptionalUuid(
    value.milestoneId,
    "milestoneId",
    fields,
    false,
  );
  const priority = readRequiredEnum(
    value.priority,
    "priority",
    PRIORITIES,
    fields,
  );
  const deadlineAt = readRequiredDateTime(
    value.deadlineAt,
    "deadlineAt",
    fields,
  );
  const deadlineType = readRequiredEnum(
    value.deadlineType,
    "deadlineType",
    DEADLINE_TYPES,
    fields,
  );
  const effortEstimateHours = readNullableEffort(
    value.effortEstimateHours,
    "effortEstimateHours",
    fields,
  );
  const requiredPeople = readRequiredInteger(
    value.requiredPeople,
    "requiredPeople",
    1,
    MAX_REQUIRED_PEOPLE,
    fields,
  );
  const assignmentMode = readRequiredEnum(
    value.assignmentMode,
    "assignmentMode",
    ASSIGNMENT_MODES,
    fields,
  );
  const requiredRoleIds = readOptionalUuidArray(
    value.requiredRoleIds,
    "requiredRoleIds",
    fields,
  );
  const requiredSkillIds = readOptionalUuidArray(
    value.requiredSkillIds,
    "requiredSkillIds",
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      teamId: teamId!,
      title: title!,
      ...(description === undefined ? {} : { description }),
      accountableUserId: accountableUserId!,
      ...(milestoneId == null ? {} : { milestoneId }),
      priority: priority!,
      deadlineAt: deadlineAt!,
      deadlineType: deadlineType!,
      ...(effortEstimateHours === undefined ? {} : { effortEstimateHours }),
      requiredPeople: requiredPeople!,
      assignmentMode: assignmentMode!,
      ...(requiredRoleIds === undefined ? {} : { requiredRoleIds }),
      ...(requiredSkillIds === undefined ? {} : { requiredSkillIds }),
    },
  };
}

export function validateTaskUpdateInput(
  value: unknown,
): ValidationResult<TaskUpdateInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, TASK_UPDATE_KEYS, fields);
  for (const field of ["status", "accountableUserId", "openWork"] as const) {
    if (field in value) {
      addError(fields, field, "PATCH /tasks/{taskId} không nhận trường này.");
    }
  }

  const expectedVersion = readRequiredInteger(
    value.expectedVersion,
    "expectedVersion",
    1,
    Number.MAX_SAFE_INTEGER,
    fields,
  );
  const title = readOptionalTrimmedString(value.title, "title", 1, 200, fields);
  const description = readNullableStringLength(
    value.description,
    "description",
    10000,
    fields,
  );
  const milestoneId = readOptionalUuid(
    value.milestoneId,
    "milestoneId",
    fields,
    true,
  );
  const priority = readEnum<Priority>(
    value.priority,
    "priority",
    PRIORITIES,
    fields,
  );
  const deadlineAt = readOptionalDateTime(
    value.deadlineAt,
    "deadlineAt",
    fields,
  );
  const deadlineType = readEnum<DeadlineType>(
    value.deadlineType,
    "deadlineType",
    DEADLINE_TYPES,
    fields,
  );
  const effortEstimateHours = readNullableEffort(
    value.effortEstimateHours,
    "effortEstimateHours",
    fields,
  );
  const requiredRoleIds = readOptionalUuidArray(
    value.requiredRoleIds,
    "requiredRoleIds",
    fields,
  );
  const requiredSkillIds = readOptionalUuidArray(
    value.requiredSkillIds,
    "requiredSkillIds",
    fields,
  );
  const reason = readOptionalTrimmedString(
    value.reason,
    "reason",
    1,
    2000,
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      expectedVersion: expectedVersion!,
      ...(title === undefined ? {} : { title }),
      ...(description === undefined ? {} : { description }),
      ...(milestoneId === undefined ? {} : { milestoneId }),
      ...(priority === undefined ? {} : { priority }),
      ...(deadlineAt === undefined ? {} : { deadlineAt }),
      ...(deadlineType === undefined ? {} : { deadlineType }),
      ...(effortEstimateHours === undefined ? {} : { effortEstimateHours }),
      ...(requiredRoleIds === undefined ? {} : { requiredRoleIds }),
      ...(requiredSkillIds === undefined ? {} : { requiredSkillIds }),
      ...(reason === undefined ? {} : { reason }),
    },
  };
}

export function validateRequiredPeopleInput(
  value: unknown,
): ValidationResult<RequiredPeopleInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, REQUIRED_PEOPLE_KEYS, fields);

  const requiredPeople = readRequiredInteger(
    value.requiredPeople,
    "requiredPeople",
    1,
    MAX_REQUIRED_PEOPLE,
    fields,
  );
  const expectedVersion = readRequiredInteger(
    value.expectedVersion,
    "expectedVersion",
    1,
    Number.MAX_SAFE_INTEGER,
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      requiredPeople: requiredPeople!,
      expectedVersion: expectedVersion!,
    },
  };
}
