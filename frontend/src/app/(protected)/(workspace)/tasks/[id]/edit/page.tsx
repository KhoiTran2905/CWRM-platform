import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import { requireWorkspace } from "@/lib/auth/server";
import { getTaskServer as getTask } from "@/lib/task/server";
import { canEditTask } from "@/lib/task/permissions";
import { toTaskErrorInfo } from "@/components/task/errors";
import { TaskErrorPanel } from "@/components/task/task-error-panel";
import { TaskForm } from "@/components/task/task-form";
import { getWorkspaceFormOptions } from "@/components/task/workspace-options";
import type { Task } from "@/lib/task/types";
import { ArrowLeft } from "lucide-react";
import "@/components/task-crud.css";

// This authenticated page waits for fresh API data before navigation completes.
export const instant = false;

export default async function TaskEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const workspace = await requireWorkspace();
  const { id } = await params;

  let task: Task | null = null;
  let errorInfo = null;

  try {
    task = await getTask(id);
  } catch (error) {
    errorInfo = toTaskErrorInfo(error);
  }

  if (errorInfo || !task) {
    return (
      <AppShell>
        <PageHeading
          eyebrow="CHỈNH SỬA CÔNG VIỆC"
          title="Không thể chỉnh sửa"
          description="Công việc được yêu cầu không tìm thấy hoặc bạn không có quyền sửa."
          action={
            <Link className="button button-secondary" href="/tasks">
              ← Danh sách công việc
            </Link>
          }
        />
        <TaskErrorPanel
          error={
            errorInfo ?? {
              status: 404,
              code: "NOT_FOUND",
              message: "Không tìm thấy công việc được yêu cầu.",
              fields: {},
            }
          }
          backHref="/tasks"
          backLabel="← Danh sách công việc"
          retryHref={`/tasks/${id}/edit`}
        />
      </AppShell>
    );
  }

  if (!canEditTask(task)) {
    return (
      <AppShell>
        <PageHeading
          eyebrow="CHỈNH SỬA CÔNG VIỆC"
          title="Không có quyền chỉnh sửa"
          description="Bạn không có quyền chỉnh sửa công việc này."
          action={
            <Link className="button button-secondary" href={`/tasks/${task.id}`}>
              <ArrowLeft size={14} />
              <span>Quay lại chi tiết</span>
            </Link>
          }
        />
        <TaskErrorPanel
          error={{
            status: 403,
            code: "FORBIDDEN",
            message: "Bạn không có quyền chỉnh sửa công việc này.",
            fields: {},
          }}
          backHref={`/tasks/${task.id}`}
          backLabel="← Quay lại chi tiết công việc"
        />
      </AppShell>
    );
  }

  const options = await getWorkspaceFormOptions(workspace.id);

  return (
    <AppShell>
      <PageHeading
        eyebrow={`CHỈNH SỬA CÔNG VIỆC · ${task.teamName}`}
        title={`Chỉnh sửa: ${task.title}`}
        description="Cập nhật tiêu đề, mô tả, mức ưu tiên, thời hạn và kỹ năng yêu cầu. Số người cần được chỉnh sửa riêng tại trang chi tiết."
        action={
          <Link className="button button-secondary" href={`/tasks/${task.id}`}>
            <ArrowLeft size={14} />
            <span>Quay lại chi tiết</span>
          </Link>
        }
      />

      <div style={{ maxWidth: 860, margin: "0 auto" }}>
        <TaskForm
          mode="edit"
          task={task}
          options={options}
          cancelHref={`/tasks/${task.id}`}
        />
      </div>
    </AppShell>
  );
}
