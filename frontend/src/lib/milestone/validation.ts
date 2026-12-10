import {
  MILESTONE_DESCRIPTION_MAX,
  MILESTONE_NAME_MAX,
  MILESTONE_NAME_MIN,
  type MilestoneConfirmInput,
  type MilestoneCreateInput,
  type MilestoneListQuery,
  type MilestonePatchInput,
} from "./contract";
import type { FieldErrors } from "@/lib/task/errors";

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; fields: FieldErrors };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RFC3339_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

const MILESTONE_LIST_QUERY_KEYS = new Set(["page", "pageSize"]);

const MILESTONE_CREATE_KEYS = new Set(["name", "description", "deadlineAt"]);

const MILESTONE_PATCH_KEYS = new Set([
  "name",
  "description",
  "deadlineAt",
  "expectedVersion",
]);

const MILESTONE_CONFIRM_KEYS = new Set(["expectedVersion"]);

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

function readRequiredName(
  value: unknown,
  field: string,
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
  if (length < MILESTONE_NAME_MIN || length > MILESTONE_NAME_MAX) {
    addError(
      fields,
      field,
      `${field} sau khi bỏ khoảng trắng phải dài từ ${MILESTONE_NAME_MIN} đến ${MILESTONE_NAME_MAX} ký tự.`,
    );
    return undefined;
  }
  return trimmed;
}

function readOptionalDescription(
  value: unknown,
  field: string,
  fields: FieldErrors,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    addError(fields, field, `${field} phải là chuỗi.`);
    return undefined;
  }
  if (characterLength(value) > MILESTONE_DESCRIPTION_MAX) {
    addError(
      fields,
      field,
      `${field} không được vượt quá ${MILESTONE_DESCRIPTION_MAX} ký tự.`,
    );
    return undefined;
  }
  return value;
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

function readRequiredVersion(
  value: unknown,
  field: string,
  fields: FieldErrors,
): number | undefined {
  if (value === undefined || value === null) {
    addError(fields, field, `${field} là bắt buộc.`);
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
      field,
      `${field} phải là số nguyên từ 1 trở lên.`,
    );
    return undefined;
  }
  return value;
}

/**
 * Kiểm tra query phân trang của GET /teams/{teamId}/milestones. Giá trị lạ,
 * trùng lặp hoặc sai kiểu bị từ chối giống forbidNonWhitelisted của backend.
 */
export function parseMilestoneListQuery(
  params: URLSearchParams,
): ValidationResult<Required<MilestoneListQuery>> {
  const fields: FieldErrors = {};
  const seen = new Set<string>();
  for (const [key] of params.entries()) {
    if (!MILESTONE_LIST_QUERY_KEYS.has(key)) {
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

  if (hasErrors(fields)) return { ok: false, fields };

  return { ok: true, value: { page, pageSize } };
}

export function milestoneListQueryToSearchParams(
  query: MilestoneListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.pageSize !== undefined) {
    params.set("pageSize", String(query.pageSize));
  }
  return params;
}

export function validateMilestoneCreateInput(
  value: unknown,
): ValidationResult<MilestoneCreateInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, MILESTONE_CREATE_KEYS, fields);

  const name = readRequiredName(value.name, "name", fields);
  const description = readOptionalDescription(
    value.description,
    "description",
    fields,
  );
  const deadlineAt = readRequiredDateTime(
    value.deadlineAt,
    "deadlineAt",
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      name: name!,
      ...(description === undefined ? {} : { description }),
      deadlineAt: deadlineAt!,
    },
  };
}

export function validateMilestonePatchInput(
  value: unknown,
): ValidationResult<MilestonePatchInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, MILESTONE_PATCH_KEYS, fields);

  const name = readRequiredName(value.name, "name", fields);
  const description = readOptionalDescription(
    value.description,
    "description",
    fields,
  );
  const deadlineAt = readRequiredDateTime(
    value.deadlineAt,
    "deadlineAt",
    fields,
  );
  const expectedVersion = readRequiredVersion(
    value.expectedVersion,
    "expectedVersion",
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return {
    ok: true,
    value: {
      name: name!,
      ...(description === undefined ? {} : { description }),
      deadlineAt: deadlineAt!,
      expectedVersion: expectedVersion!,
    },
  };
}

export function validateMilestoneConfirmInput(
  value: unknown,
): ValidationResult<MilestoneConfirmInput> {
  const fields: FieldErrors = {};
  if (!isRecord(value)) {
    addError(fields, "request", "Dữ liệu gửi lên phải là một đối tượng JSON.");
    return { ok: false, fields };
  }
  rejectUnknownKeys(value, MILESTONE_CONFIRM_KEYS, fields);

  const expectedVersion = readRequiredVersion(
    value.expectedVersion,
    "expectedVersion",
    fields,
  );

  if (hasErrors(fields)) return { ok: false, fields };

  return { ok: true, value: { expectedVersion: expectedVersion! } };
}
