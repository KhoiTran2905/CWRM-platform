export interface TaskErrorInfo {
  status: number;
  code: string;
  message: string;
  fields: Record<string, string[]>;
  currentVersion?: number;
  unsupportedFilters?: string[];
}

type ErrorLike = {
  status?: unknown;
  code?: unknown;
  message?: unknown;
  fields?: unknown;
  details?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function readFields(value: unknown): Record<string, string[]> {
  const source = asRecord(value);
  const fields: Record<string, string[]> = {};
  for (const [key, raw] of Object.entries(source)) {
    if (Array.isArray(raw)) {
      fields[key] = raw.filter((item): item is string => typeof item === "string");
    } else if (typeof raw === "string") {
      fields[key] = [raw];
    }
  }
  return fields;
}

export function toTaskErrorInfo(error: unknown): TaskErrorInfo {
  const source = asRecord(error) as ErrorLike;
  const details = asRecord(source.details);
  const fields = readFields(source.fields ?? details.fields);
  if (source.status === 422 && (source.code === "MILESTONE_TEAM_MISMATCH" ||
      (source.code === "INVALID_STATE_TRANSITION" && details.milestoneStatus === "COMPLETED"))) {
    fields.milestoneId = [source.code === "MILESTONE_TEAM_MISMATCH"
      ? "Milestone phải thuộc cùng Team với công việc."
      : "Milestone đã hoàn thành. Hãy chọn mốc khác hoặc bỏ chọn."];
  }
  const currentVersion =
    typeof details.currentVersion === "number" ? details.currentVersion : undefined;
  const unsupportedFilters = Array.isArray(details.unsupportedFilters)
    ? details.unsupportedFilters.filter((item): item is string => typeof item === "string")
    : undefined;

  if (typeof source.status === "number" && typeof source.code === "string") {
    return {
      status: source.status,
      code: source.code,
      message:
        typeof source.message === "string" && source.message.trim()
          ? source.message
          : "Yêu cầu không thể hoàn tất.",
      fields,
      ...(currentVersion === undefined ? {} : { currentVersion }),
      ...(unsupportedFilters === undefined ? {} : { unsupportedFilters }),
    };
  }

  return {
    status: 0,
    code: "INTERNAL_ERROR",
    message:
      error instanceof Error && error.message
        ? error.message
        : "Không thể kết nối dịch vụ. Vui lòng thử lại.",
    fields,
  };
}

export function isTaskApiError(error: unknown): boolean {
  const source = asRecord(error);
  return typeof source.status === "number" && typeof source.code === "string";
}

export function isUnauthenticated(error: unknown): boolean {
  return toTaskErrorInfo(error).status === 401;
}
