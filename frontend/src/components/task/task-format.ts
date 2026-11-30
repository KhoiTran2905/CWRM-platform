import type {
  TaskAssignmentMode,
  TaskDeadlineType,
  TaskPriority,
} from "@/lib/task/types";

const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDateTimeUtc(value: string | null | undefined): string {
  if (!value) return "Chưa có";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Không hợp lệ";
  return `${dateTimeFormatter.format(date)} UTC`;
}

export function formatDateUtc(value: string | null | undefined): string {
  if (!value) return "Chưa có";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Không hợp lệ";
  return dateFormatter.format(date);
}

export function toDateTimeLocalUtc(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(
    date.getUTCHours(),
  )}:${pad(date.getUTCMinutes())}`;
}

export function toIsoFromDateTimeLocal(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return "";
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  const date = new Date(`${withSeconds}Z`);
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
  return options.find((item) => item.id === id)?.name ?? shortId(id);
}
