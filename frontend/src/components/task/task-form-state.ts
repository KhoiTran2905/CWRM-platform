import type {
  TaskAssignmentMode,
  TaskDeadlineType,
  TaskFormOptions,
  TaskPriority,
} from "@/lib/task/types";
import { toDateTimeLocalUtc } from "./task-format";

/**
 * Tập con các trường của Task mà form chỉnh sửa cần để khởi tạo. Khai báo theo
 * dạng cấu trúc để vừa nhận `Task` đầy đủ từ Server Component, vừa dễ kiểm thử
 * bằng một snapshot tối giản.
 */
export interface TaskFormSource {
  id?: string | null;
  version?: number | null;
  title?: string | null;
  description?: string | null;
  teamId?: string | null;
  accountableUserId?: string | null;
  priority?: TaskPriority | null;
  deadlineAt?: string | null;
  deadlineType?: TaskDeadlineType | null;
  assignmentMode?: TaskAssignmentMode | null;
  effortEstimateHours?: number | null;
  requiredPeople?: number | null;
  requiredRoleIds?: string[] | null;
  requiredSkillIds?: string[] | null;
}

export interface TaskFormInitialValues {
  syncKey: string;
  version: number;
  title: string;
  description: string;
  teamId: string;
  accountableUserId: string;
  priority: TaskPriority;
  deadlineType: TaskDeadlineType;
  assignmentMode: TaskAssignmentMode;
  deadlineLocal: string;
  deadlineIso: string;
  effort: string;
  requiredPeople: string;
  roleIds: string[];
  skillIds: string[];
  initialDeadlineLocal: string;
  initialDeadlineIso: string;
  initialDeadlineType: TaskDeadlineType;
}

/**
 * Khóa đồng bộ của form: id + version. Dùng làm React `key` cho phần thân form
 * để buộc khởi tạo lại toàn bộ useState khi Server Component trả về một phiên
 * bản Task mới (ví dụ ngay sau khi lưu rồi mở lại form mà không F5).
 *
 * - Cùng version (form chỉ rerender bình thường) -> key giữ nguyên, không mất
 *   bản nhập đang dở.
 * - Version đổi (save thành công / người khác cập nhật) -> key đổi, form mount
 *   lại và lấy dữ liệu từ snapshot mới nhất.
 */
export function taskFormSyncKey(task?: TaskFormSource | null): string {
  return `${task?.id ?? "new"}:${task?.version ?? 0}`;
}

/**
 * Trả về các ID đang được chọn trên Task nhưng không xuất hiện trong danh mục
 * đã tải (do lỗi tải danh mục hoặc danh mục bị cắt trang). Dùng để render input
 * ẩn bảo toàn yêu cầu chuyên môn khi người dùng chỉ sửa trường khác.
 */
export function unlistedSelectedIds(
  selectedIds: readonly string[],
  catalog: ReadonlyArray<{ id: string }>,
): string[] {
  const known = new Set(catalog.map((item) => item.id));
  return selectedIds.filter((id) => !known.has(id));
}

/**
 * Sinh toàn bộ giá trị khởi tạo cho form từ một snapshot Task. Tất cả trường
 * (title, effort, priority, deadline, deadlineType, roleIds, skillIds...) đều
 * lấy từ cùng một snapshot để không trộn dữ liệu cũ/mới.
 */
export function createTaskFormInitialValues(
  task: TaskFormSource | undefined,
  options: TaskFormOptions,
): TaskFormInitialValues {
  const deadlineLocal = toDateTimeLocalUtc(task?.deadlineAt ?? undefined);
  const initialDeadlineIso = task?.deadlineAt ?? "";
  const initialDeadlineType = task?.deadlineType ?? "FLEXIBLE";
  const initialTeamId = task?.teamId ?? options.teams[0]?.id ?? "";
  const initialAccountable =
    task?.accountableUserId ??
    options.accountableUsers.find((item) => item.teamId === initialTeamId)?.userId ??
    "";
  const hasEffort =
    task?.effortEstimateHours !== null &&
    task?.effortEstimateHours !== undefined;

  return {
    syncKey: taskFormSyncKey(task),
    version: task?.version ?? 0,
    title: task?.title ?? "",
    description: task?.description ?? "",
    teamId: initialTeamId,
    accountableUserId: initialAccountable,
    priority: task?.priority ?? "MEDIUM",
    deadlineType: initialDeadlineType,
    assignmentMode: task?.assignmentMode ?? "DIRECT",
    deadlineLocal,
    deadlineIso: initialDeadlineIso,
    effort: hasEffort ? String(task?.effortEstimateHours) : "",
    requiredPeople: String(task?.requiredPeople ?? 1),
    roleIds: [...(task?.requiredRoleIds ?? [])],
    skillIds: [...(task?.requiredSkillIds ?? [])],
    initialDeadlineLocal: deadlineLocal,
    initialDeadlineIso,
    initialDeadlineType,
  };
}
