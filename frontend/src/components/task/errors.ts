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

function hours(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatHours(value: number): string {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value);
}

/**
 * C58: PATCH Task/Assignment trả 422 EFFORT_ALLOCATION_EXCEEDED khi estimate mới
 * nhỏ hơn tổng allocation còn hiệu lực (hoặc bỏ estimate khi vẫn còn allocation).
 * Gắn thông báo vào đúng ô ước lượng; dùng details của backend, không đoán từ text.
 */
function effortAllocationMessage(details: Record<string, unknown>): string {
  const estimate = hours(details.taskEffortEstimateHours);
  const direct = hours(details.allocatedHours);
  const others = hours(details.allocatedToOthersHours);
  const requested = hours(details.requestedHours) ?? 0;
  const allocated = direct ?? (others === null ? null : others + requested);
  if (allocated === null) {
    return "Ước lượng không đủ cho tổng effort đã phân bổ. Hãy tăng ước lượng hoặc giảm phân bổ trước khi lưu.";
  }
  if (estimate === null) {
    return `Không thể bỏ ước lượng khi còn ${formatHours(allocated)} giờ đã phân bổ. Hãy giữ hoặc tăng ước lượng trước khi lưu.`;
  }
  return `Ước lượng ${formatHours(estimate)} giờ nhỏ hơn tổng ${formatHours(allocated)} giờ đã phân bổ. Hãy tăng ước lượng hoặc giảm phân bổ trước khi lưu.`;
}

export function toTaskErrorInfo(error: unknown): TaskErrorInfo {
  const source = asRecord(error) as ErrorLike;
  const details = asRecord(source.details);
  const fields = readFields(source.fields ?? details.fields);
  if (
    source.status === 422 &&
    source.code === "EFFORT_ALLOCATION_EXCEEDED" &&
    !fields.effortEstimateHours?.length
  ) {
    fields.effortEstimateHours = [effortAllocationMessage(details)];
  }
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
