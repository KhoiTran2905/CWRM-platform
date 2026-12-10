import type { Milestone, MilestoneStatus } from "@/lib/milestone/contract";
import { formatDateTimeVn } from "@/components/task/task-format";

const STATUS_LABELS: Record<MilestoneStatus, string> = {
  OPEN: "Đang mở",
  READY: "Sẵn sàng xác nhận",
  COMPLETED: "Đã hoàn thành",
};

const STATUS_BADGE_CLASSES: Record<MilestoneStatus, string> = {
  OPEN: "task-badge task-badge-todo",
  READY: "task-badge task-badge-review",
  COMPLETED: "task-badge task-badge-done",
};

const STATUS_HINTS: Record<MilestoneStatus, string> = {
  OPEN: "Milestone đang mở. Hoàn thành toàn bộ công việc để chuyển sang trạng thái Sẵn sàng xác nhận.",
  READY:
    "Toàn bộ công việc đã hoàn thành. Manager có thể xác nhận hoàn thành milestone.",
  COMPLETED:
    "Milestone đã được Manager xác nhận hoàn thành và không thể chỉnh sửa hoặc thay đổi tập công việc.",
};

export function milestoneStatusLabel(status: MilestoneStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function milestoneStatusBadgeClass(status: MilestoneStatus): string {
  return STATUS_BADGE_CLASSES[status] ?? "task-badge";
}

export function milestoneStatusHint(status: MilestoneStatus): string {
  return STATUS_HINTS[status] ?? "";
}

/**
 * READY chỉ là trạng thái "đủ điều kiện để Manager xác nhận", không phải đã
 * hoàn thành. Chỉ thao tác confirm-completion mới chuyển milestone sang
 * COMPLETED; UI không bao giờ tự đánh dấu hoàn thành.
 */
export function isMilestoneConfirmable(status: MilestoneStatus): boolean {
  return status === "READY";
}

export function isMilestoneEditable(status: MilestoneStatus): boolean {
  return status !== "COMPLETED";
}

export function formatMilestoneTaskCounts(
  doneTaskCount: number,
  totalTaskCount: number,
): string {
  const done = Number.isFinite(doneTaskCount) ? Math.max(0, doneTaskCount) : 0;
  const total = Number.isFinite(totalTaskCount) ? Math.max(0, totalTaskCount) : 0;
  return `${done}/${total} công việc hoàn thành`;
}

/**
 * Chỉ hiển thị dữ liệu xác nhận có thật trong response. Không bịa tên người
 * xác nhận và không dùng UUID thô làm nhãn chính khi response thiếu thông tin.
 */
export function formatMilestoneConfirmation(
  milestone: Pick<Milestone, "confirmedAt" | "confirmedByUserId">,
): string {
  if (milestone.confirmedAt) {
    return `Đã xác nhận lúc ${formatDateTimeVn(milestone.confirmedAt)}`;
  }
  if (milestone.confirmedByUserId) {
    return "Đã ghi nhận người xác nhận (chưa có thời điểm xác nhận)";
  }
  return "Chưa xác nhận";
}

export function formatMilestoneDeadline(
  deadlineAt: string | null | undefined,
): string {
  return formatDateTimeVn(deadlineAt);
}
