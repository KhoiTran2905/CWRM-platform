"use client";

import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FilterX,
  Pencil,
  Plus,
} from "lucide-react";
import { canEditTask } from "@/lib/task/permissions";
import type {
  AssignmentMode,
  Priority,
  Task,
  TaskListQuery,
  TaskPage,
  TaskStatus,
} from "@/components/task/types";
import {
  assignmentModeLabel,
  deadlineTypeLabel,
  formatDateTimeVn,
  formatHours,
  formatPeople,
  priorityLabel,
} from "@/components/task/task-format";
import "@/components/task-crud.css";

const statusOptions: Array<{ value: TaskStatus; label: string }> = [
  { value: "TO_DO", label: "Chờ thực hiện (To Do)" },
  { value: "IN_PROGRESS", label: "Đang làm (In Progress)" },
  { value: "BLOCKED", label: "Bị nghẽn (Blocked)" },
  { value: "REVIEW", label: "Nghiệm thu (Review)" },
  { value: "DONE", label: "Hoàn thành (Done)" },
];

const priorityOptions: Array<{ value: Priority; label: string }> = [
  { value: "LOW", label: "Thấp (Low)" },
  { value: "MEDIUM", label: "Trung bình (Medium)" },
  { value: "HIGH", label: "Cao (High)" },
  { value: "CRITICAL", label: "Khẩn cấp (Critical)" },
];

const assignmentModeOptions: Array<{ value: AssignmentMode; label: string }> = [
  { value: "DIRECT", label: "Giao trực tiếp (Direct)" },
  { value: "OPEN_WORK", label: "Nhận việc tự do (Open Work)" },
];

function statusBadgeClass(status: TaskStatus): string {
  switch (status) {
    case "TO_DO":
      return "task-badge task-badge-todo";
    case "IN_PROGRESS":
      return "task-badge task-badge-inprogress";
    case "BLOCKED":
      return "task-badge task-badge-blocked";
    case "REVIEW":
      return "task-badge task-badge-review";
    case "DONE":
      return "task-badge task-badge-done";
    default:
      return "task-badge";
  }
}

function statusBadgeLabel(status: TaskStatus): string {
  switch (status) {
    case "TO_DO":
      return "Chờ thực hiện";
    case "IN_PROGRESS":
      return "Đang làm";
    case "BLOCKED":
      return "Bị nghẽn";
    case "REVIEW":
      return "Nghiệm thu";
    case "DONE":
      return "Hoàn thành";
    default:
      return status;
  }
}

function priorityBadgeClass(priority: Priority): string {
  switch (priority) {
    case "LOW":
      return "task-badge task-badge-low";
    case "MEDIUM":
      return "task-badge task-badge-medium";
    case "HIGH":
      return "task-badge task-badge-high";
    case "CRITICAL":
      return "task-badge task-badge-critical";
    default:
      return "task-badge";
  }
}

export function TaskListView({
  pageData,
  query,
  teams,
  canCreate = false,
}: {
  pageData: TaskPage;
  query: TaskListQuery;
  teams: Array<{ id: string; name: string }>;
  canCreate?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const total = pageData.total;
  const page = pageData.page || 1;
  const pageSize = pageData.pageSize || 10;
  const totalPages = Math.ceil(total / pageSize) || 1;
  const items = pageData.items || [];

  const hasFilter = Boolean(
    query.status ||
      query.priority ||
      query.assignmentMode ||
      query.teamId ||
      query.riskLevel ||
      query.responsibleUserId ||
      query.openWorkState,
  );

  function updateFilter(name: string, value: string) {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (value) {
      params.set(name, value);
    } else {
      params.delete(name);
    }
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
  }

  function pageHref(targetPage: number): string {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("page", String(targetPage));
    return `${pathname}?${params.toString()}`;
  }

  return (
    <div className="task-list-container">
      {/* Filter toolbar */}
      <div className="task-filter-bar">
        <div className="task-filter-group">
          <select
            className="task-filter-select"
            value={query.status ?? ""}
            onChange={(e) => updateFilter("status", e.target.value)}
            aria-label="Lọc theo trạng thái"
          >
            <option value="">Tất cả trạng thái</option>
            {statusOptions.map((opt) => (
              <option value={opt.value} key={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            className="task-filter-select"
            value={query.priority ?? ""}
            onChange={(e) => updateFilter("priority", e.target.value)}
            aria-label="Lọc theo độ ưu tiên"
          >
            <option value="">Tất cả mức ưu tiên</option>
            {priorityOptions.map((opt) => (
              <option value={opt.value} key={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            className="task-filter-select"
            value={query.assignmentMode ?? ""}
            onChange={(e) => updateFilter("assignmentMode", e.target.value)}
            aria-label="Lọc theo hình thức nhận việc"
          >
            <option value="">Tất cả hình thức</option>
            {assignmentModeOptions.map((opt) => (
              <option value={opt.value} key={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {teams.length > 0 ? (
            <select
              className="task-filter-select"
              value={query.teamId ?? ""}
              onChange={(e) => updateFilter("teamId", e.target.value)}
              aria-label="Lọc theo nhóm"
            >
              <option value="">Tất cả nhóm ({teams.length})</option>
              {teams.map((team) => (
                <option value={team.id} key={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          ) : null}

          {hasFilter ? (
            <Link href={pathname} className="task-filter-btn" title="Xóa tất cả bộ lọc">
              <FilterX size={14} />
              <span>Bỏ lọc</span>
            </Link>
          ) : null}
        </div>
      </div>

      {/* Table content */}
      <div className="task-crud-table-wrap">
        <table className="task-crud-table">
          <thead>
            <tr>
              <th>Công việc</th>
              <th>Nhóm</th>
              <th>Trạng thái</th>
              <th>Rủi ro</th>
              <th>Độ ưu tiên</th>
              <th>Hình thức</th>
              <th>Người phê duyệt (A)</th>
              <th>Người thực hiện (R)</th>
              <th>Hạn hoàn thành (GMT+7)</th>
              <th>Nhân sự</th>
              <th>Ước lượng</th>
              <th style={{ textAlign: "right" }}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={12} style={{ textAlign: "center", padding: "40px 16px" }}>
                  <p style={{ fontSize: "14px", fontWeight: 700, margin: "0 0 6px", color: "var(--heading)" }}>
                    {hasFilter
                      ? "Không tìm thấy công việc nào phù hợp với bộ lọc"
                      : canCreate
                        ? "Chưa có công việc nào trong danh sách"
                        : "Chưa có công việc nào trong phạm vi được xem"}
                  </p>
                  <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 16px" }}>
                    {hasFilter
                      ? "Hãy điều chỉnh hoặc xóa bớt tiêu chí lọc để xem các công việc khác."
                      : canCreate
                        ? "Hãy khởi tạo công việc đầu tiên để thiết lập phân công trách nhiệm."
                        : "Hiện chưa có công việc nào thuộc nhóm hoặc phạm vi bạn được phép xem."}
                  </p>
                  <div className="button-row" style={{ justifyContent: "center" }}>
                    {hasFilter ? (
                      <Link href={pathname} className="button button-secondary">
                        <FilterX size={14} />
                        <span>Xóa bộ lọc</span>
                      </Link>
                    ) : null}
                    {canCreate ? (
                      <Link href="/tasks/new" className="button button-primary">
                        <Plus size={14} />
                        <span>Tạo công việc mới</span>
                      </Link>
                    ) : null}
                  </div>
                </td>
              </tr>
            ) : (
              items.map((task: Task) => {
                const responsibleDisplay =
                  task.responsibleUsers?.length > 0
                    ? task.responsibleUsers.map((u) => u.displayName).join(", ")
                    : task.responsibleUserIds?.length > 0
                      ? `${task.responsibleUserIds.length} người`
                      : "Chưa gán";

                const canEdit = canEditTask(task);

                return (
                  <tr key={task.id}>
                    <td>
                      <div className="task-title-cell">
                        <Link href={`/tasks/${task.id}`} className="task-title-link">
                          {task.title}
                        </Link>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{task.teamName}</span>
                    </td>
                    <td>
                      <span className={statusBadgeClass(task.status)}>
                        {statusBadgeLabel(task.status)}
                      </span>
                    </td>
                    <td>
                      <span
                        className={
                          !task.risk || !task.risk.isCurrent
                            ? "task-badge"
                            : task.risk.riskLevel === "HIGH"
                              ? "task-badge task-badge-blocked"
                              : task.risk.riskLevel === "MEDIUM"
                                ? "task-badge task-badge-review"
                                : "task-badge task-badge-done"
                        }
                      >
                        {!task.risk
                          ? task.status === "DONE"
                            ? "Không áp dụng"
                            : "Chưa đánh giá"
                          : !task.risk.isCurrent
                            ? "Đánh giá đã cũ"
                            : task.risk.riskLevel === "HIGH"
                              ? "Cao"
                              : task.risk.riskLevel === "MEDIUM"
                                ? "Trung bình"
                                : "Thấp"}
                      </span>
                    </td>
                    <td>
                      <span className={priorityBadgeClass(task.priority)}>
                        {priorityLabel(task.priority)}
                      </span>
                    </td>
                    <td>
                      <span className="task-pill">
                        {assignmentModeLabel(task.assignmentMode)}
                      </span>
                    </td>
                    <td>
                      <div className="task-cell-people">
                        <strong>{task.accountableUser?.displayName ?? "Chưa chỉ định"}</strong>
                      </div>
                    </td>
                    <td>
                      <div className="task-cell-people">
                        <span>{responsibleDisplay}</span>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span>{formatDateTimeVn(task.deadlineAt)}</span>
                        <small style={{ color: "var(--text-2)", fontSize: 11.5 }}>
                          {deadlineTypeLabel(task.deadlineType)}
                        </small>
                      </div>
                    </td>
                    <td>
                      <span>{formatPeople(task.requiredPeople, task.occupiedSlots)}</span>
                    </td>
                    <td>
                      <span>{formatHours(task.effortEstimateHours)}</span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <Link
                          href={`/tasks/${task.id}`}
                          className="button button-secondary"
                          style={{ minHeight: 30, padding: "0 8px", fontSize: 11 }}
                          title="Xem chi tiết công việc"
                          aria-label={`Chi tiết task ${task.id}`}
                        >
                          <ExternalLink size={13} />
                          <span>Chi tiết</span>
                        </Link>
                        {canEdit ? (
                          <Link
                            href={`/tasks/${task.id}/edit`}
                            className="button button-secondary"
                            style={{ minHeight: 30, padding: "0 8px", fontSize: 11 }}
                            title="Chỉnh sửa công việc"
                            aria-label={`Sửa task ${task.id}`}
                          >
                            <Pencil size={13} />
                            <span>Sửa</span>
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {/* Pagination footer */}
        {total > 0 ? (
          <div className="task-pagination">
            <div className="task-pagination-info">
              Hiển thị {Math.min((page - 1) * pageSize + 1, total)}–
              {Math.min(page * pageSize, total)} trong tổng số <strong>{total}</strong> công việc
              (Trang {page} / {totalPages})
            </div>
            <div className="task-pagination-buttons">
              <Link
                href={page > 1 ? pageHref(page - 1) : "#"}
                className="task-page-btn"
                aria-disabled={page <= 1}
                tabIndex={page <= 1 ? -1 : undefined}
                style={page <= 1 ? { pointerEvents: "none", opacity: 0.5 } : {}}
              >
                <ChevronLeft size={14} />
                <span>Trước</span>
              </Link>
              <Link
                href={page < totalPages ? pageHref(page + 1) : "#"}
                className="task-page-btn"
                aria-disabled={page >= totalPages}
                tabIndex={page >= totalPages ? -1 : undefined}
                style={page >= totalPages ? { pointerEvents: "none", opacity: 0.5 } : {}}
              >
                <span>Sau</span>
                <ChevronRight size={14} />
              </Link>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
