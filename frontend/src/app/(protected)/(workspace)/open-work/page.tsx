import { redirect } from 'next/navigation';
import Link from "next/link";
import { collectComplete, validatePage } from "@/lib/assignment/pagination";
import { AppShell, PageHeading } from "@/components/app-shell";
import { OpenWorkBoard } from "@/components/open-work/open-work-board";
import { TaskErrorPanel } from "@/components/task/task-error-panel";
import { toTaskErrorInfo } from "@/components/task/errors";
import { getWorkspaceFormOptions } from "@/components/task/workspace-options";
import {
  isWorkspaceManager,
  requireAccount,
  requireWorkspace,
} from "@/lib/auth/server";
import { listTasksServer } from "@/lib/task/server";
import { openWorkQuery, openWorkHref } from "@/lib/assignment/open-work-query";
import type { Task, TaskPage } from "@/lib/task/contract";
import {
  toAssignmentErrorInfo,
  type AssignmentErrorInfo,
  type OpenWorkRequest,
} from "@/lib/assignment";
import {
  listMyOpenWorkRequestsServer,
  listWorkspaceOpenWorkRequestsServer,
} from "@/lib/assignment/server";
import "@/components/task-crud.css";

// This authenticated page waits for fresh API data before navigation completes.
export const instant = false;

export default async function OpenWorkPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { page: currentPage, state } = openWorkQuery(params);
  let totalTasks = 0;
  const [workspace, account] = await Promise.all([
    requireWorkspace(),
    requireAccount(),
  ]);
  const [isManager, options] = await Promise.all([
    isWorkspaceManager(workspace.id),
    getWorkspaceFormOptions(workspace.id),
  ]);

  let tasks: Task[] = [];
  let taskError = null;

  try {
    const page: TaskPage = await listTasksServer({
      workspaceId: workspace.id,
      assignmentMode: "OPEN_WORK",
      ...(state ? { openWorkState: state } : {}),
      page: currentPage,
      pageSize: 20,
    });
    validatePage(page, currentPage, 20);
    totalTasks = page.total;
    tasks = page.items;
  } catch (error) {
    taskError = toTaskErrorInfo(error);
  }

  if (!taskError && currentPage > Math.max(1, Math.ceil(totalTasks / 20))) {
    redirect(openWorkHref(Math.max(1, Math.ceil(totalTasks / 20)), state));
  }

  let myRequests: OpenWorkRequest[] = [];
  let myError: AssignmentErrorInfo | null = null;

  try {
    const page = await collectComplete<OpenWorkRequest>((page, pageSize) => listMyOpenWorkRequestsServer({ workspaceId: workspace.id, page, pageSize }));
    myRequests = page.items;
  } catch (error) {
    myError = toAssignmentErrorInfo(error);
  }

  let managerRequests: OpenWorkRequest[] = [];
  let managerError: AssignmentErrorInfo | null = null;

  if (isManager) {
    try {
      const page = await collectComplete<OpenWorkRequest>((page, pageSize) => listWorkspaceOpenWorkRequestsServer(workspace.id, { page, pageSize }));
      managerRequests = page.items;
    } catch (error) {
      managerError = toAssignmentErrorInfo(error);
    }
  }

  return (
    <AppShell>
      <PageHeading
        eyebrow="Thành viên / Việc mở"
        title={isManager ? "Quản lý nhận việc tự do" : "Tìm công việc nhận tự do"}
        description={isManager ? "Theo dõi trạng thái đăng ký và duyệt người thực hiện cho từng công việc." : "Xem công việc, kiểm tra số vị trí còn trống và gửi đơn đăng ký."}
      />

      <div
        className="profile-badge"
        style={{ marginBottom: 10, padding: "6px 12px", fontSize: "12px", flexShrink: 0, flexWrap: "wrap", maxWidth: "100%", overflowWrap: "anywhere" }}
      >
        <span>Tài khoản đăng nhập:</span>{" "}
        <strong>{account.displayName}</strong> · <span>{account.email}</span>
        {" · "}
        <span>{isManager ? "Trưởng nhóm" : "Thành viên"}</span>
      </div>

      {taskError ? (
        <TaskErrorPanel
          error={taskError}
          backHref="/workspaces"
          backLabel="← Danh sách Workspace"
          retryHref="/open-work"
        />
      ) : (
        <>
          {myError ? (
            <div className="task-alert task-alert-warning" role="alert">
              <span>
                Chưa tải được trạng thái yêu cầu nhận việc của bạn: {myError.message}
              </span>
            </div>
          ) : null}
          {isManager && managerError ? (
            <div className="task-alert task-alert-warning" role="alert">
              <span>
                Chưa tải được hàng chờ duyệt của workspace: {managerError.message}
              </span>
            </div>
          ) : null}
          <form action="/open-work" method="get" className="button-row" style={{ marginBottom: 16 }}>
            <label className="field">Trạng thái nhận việc<select name="state" defaultValue={state ?? ""}>
              <option value="">Tất cả trạng thái</option><option value="NOT_OPENED">Chưa mở đăng ký</option>
              <option value="OPEN">Đang mở đăng ký</option><option value="TEMPORARILY_FULL">Tạm đầy chỗ</option><option value="CLOSED">Đã đóng</option>
            </select></label><button className="button button-secondary" type="submit">Áp dụng</button>
          </form>
          <nav aria-label="Phân trang việc mở" className="button-row" style={{ marginBottom: 16 }}>
            <span>Trang {currentPage}/{Math.max(1, Math.ceil(totalTasks / 20))} · {totalTasks} công việc trong phạm vi được xem</span>
            {currentPage > 1 ? <Link className="button button-secondary" href={openWorkHref(currentPage - 1, state)}>Trang trước</Link> : null}
            {currentPage * 20 < totalTasks ? <Link className="button button-secondary" href={openWorkHref(currentPage + 1, state)}>Trang sau</Link> : null}
          </nav>
          <OpenWorkBoard
            tasks={tasks}
            myRequests={myRequests}
            managerRequests={managerRequests}
            isManager={isManager}
            roles={options.roles}
            skills={options.skills}
          />
        </>
      )}
    </AppShell>
  );
}
