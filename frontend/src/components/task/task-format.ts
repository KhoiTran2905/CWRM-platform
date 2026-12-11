import type {
  TaskAssignmentMode,
  TaskDeadlineType,
  TaskPriority,
} from "@/lib/task/types";

const DISPLAY_TIME_ZONE = "Asia/Ho_Chi_Minh";

const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: DISPLAY_TIME_ZONE,
});

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: DISPLAY_TIME_ZONE,
});

const localInputFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: DISPLAY_TIME_ZONE,
});

export function formatDateTimeVn(value: string | null | undefined): string {
  if (!value) return "Chưa có";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Không hợp lệ";
  return `${dateTimeFormatter.format(date)} (GMT+7)`;
}

export function formatDateVn(value: string | null | undefined): string {
  if (!value) return "Chưa có";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Không hợp lệ";
  return dateFormatter.format(date);
}

export function toDateTimeLocalVn(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(
    localInputFormatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
}

export function toIsoFromDateTimeLocal(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return "";
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  const date = new Date(`${withSeconds}+07:00`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

export function formatHours(value: number | null | undefined): string {
  if (value === null || value === undefined) return "Chưa ước lượng";
  return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value)} giờ`;
}

export function formatPeople(required: number, occupied?: number): string {
  if (typeof occupied === "number") return `${occupied}/${required} vị trí`;
  return `${required} vị trí`;
}

export function priorityLabel(value: TaskPriority): string {
  return (
    {
      LOW: "Thấp",
      MEDIUM: "Trung bình",
      HIGH: "Cao",
      CRITICAL: "Khẩn cấp",
    } as Record<TaskPriority, string>
  )[value];
}

export function deadlineTypeLabel(value: TaskDeadlineType): string {
  return value === "FIXED" ? "Cố định" : "Linh hoạt";
}

export function assignmentModeLabel(value: TaskAssignmentMode): string {
  return value === "DIRECT" ? "Giao trực tiếp" : "Nhận việc tự do";
}

export function initials(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? "" : "";
  return `${first}${last}`.toUpperCase();
}

export function shortId(id: string): string {
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

export function labelFor(
  id: string,
  options: Array<{ id: string; name: string }>,
): string {
  const target = id.trim().toLowerCase();
  return options.find((item) => item.id.trim().toLowerCase() === target)?.name ?? shortId(id);
}

export interface CatalogLabelResolution {
  names: string[];
  missingCount: number;
  incomplete: boolean;
}

/**
 * Ghép ID role/skill sang tên danh mục thật; không trả về ID rút gọn như tên.
 * Khi danh mục lỗi/bị cắt hoặc thiếu bản ghi, đánh dấu incomplete để UI báo rõ và cho thử lại.
 */
export function resolveCatalogLabels(
  ids: string[] | undefined,
  options: Array<{ id: string; name: string }>,
  state: { failed?: boolean; truncated?: boolean },
): CatalogLabelResolution {
  if (!ids || ids.length === 0) {
    return { names: [], missingCount: 0, incomplete: false };
  }
  if (state.failed) {
    return { names: [], missingCount: ids.length, incomplete: true };
  }

  const byId = new Map<string, string>();
  for (const item of options) {
    const name = item.name.trim();
    if (name) {
      byId.set(item.id.trim().toLowerCase(), name);
    }
  }

  const names: string[] = [];
  let missingCount = 0;
  for (const id of ids) {
    const matched = byId.get(id.trim().toLowerCase());
    if (matched) {
      names.push(matched);
    } else {
      missingCount += 1;
    }
  }

  return {
    names,
    missingCount,
    incomplete: Boolean(state.truncated) || missingCount > 0,
  };
}
