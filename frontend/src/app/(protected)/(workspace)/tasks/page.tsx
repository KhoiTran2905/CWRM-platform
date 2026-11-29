import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import { isWorkspaceManager, requireWorkspace } from "@/lib/auth/server";
import { listTasksServer as listTasks } from "@/lib/task/server";
import type {
  AssignmentMode,
  Priority,
  TaskListQuery,
  TaskPage,
  TaskStatus,
} from "@/components/task/types";
import { toTaskErrorInfo } from "@/components/task/errors";
import { TaskErrorPanel } from "@/components/task/task-error-panel";
import { TaskListView } from "@/components/task/task-list-view";
import { getWorkspaceFormOptions } from "@/components/task/workspace-options";
import "@/components/task-crud.css";

function firstString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function TasksPage(props: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const workspace = await requireWorkspace();
  const search = props.searchParams ? await props.searchParams : {};

  const page = Number(firstString(search.page)) || 1;
  const pageSize = Number(firstString(search.pageSize)) || 10;
  const teamId = firstString(search.teamId);
  const status = firstString(search.status) as TaskStatus | undefined;
  const priority = firstString(search.priority) as Priority | undefined;
  const assignmentMode = firstString(search.assignmentMode) as AssignmentMode | undefined;
  const accountableUserId = firstString(search.accountableUserId);
  const deadlineBefore = firstString(search.deadlineBefore);
  const deadlineAfter = firstString(search.deadlineAfter);
  const riskLevel = firstString(search.riskLevel);
  const responsibleUserId = firstString(search.responsibleUserId);
  const openWorkState = firstString(search.openWorkState);

  const query: TaskListQuery = {
    workspaceId: workspace.id,
    page,
    pageSize,
    ...(teamId ? { teamId } : {}),
    ...(status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(assignmentMode ? { assignmentMode } : {}),
    ...(accountableUserId ? { accountableUserId } : {}),
    ...(deadlineBefore ? { deadlineBefore } : {}),
    ...(deadlineAfter ? { deadlineAfter } : {}),
    ...(riskLevel ? { riskLevel: riskLevel as TaskListQuery["riskLevel"] } : {}),
    ...(responsibleUserId ? { responsibleUserId } : {}),
    ...(openWorkState ? { openWorkState: openWorkState as TaskListQuery["openWorkState"] } : {}),
  };

  const [options, canCreate] = await Promise.all([
    getWorkspaceFormOptions(workspace.id),
    isWorkspaceManager(workspace.id),
  ]);

  let pageData: TaskPage = { page: 1, pageSize: 10, total: 0, items: [] };
  let errorInfo = null;

  try {
    pageData = await listTasks(query);
  } catch (error) {
    const parsed = toTaskErrorInfo(error);
    if (parsed.code === "FILTER_NOT_AVAILABLE") {
      console.warn("[tasks] Filter not available:", parsed.unsupportedFilters, parsed.message);
    }
    errorInfo = parsed;
  }

  return (
    <AppShell>
      <PageHeading
        eyebrow="ĐIỀU HÀNH DỰ ÁN"
        title="Danh sách công việc"
        description="Theo dõi toàn bộ công việc trong không gian dự án, phân công trách nhiệm RACI và kiểm soát tiến độ thực tế."
        action={
          canCreate ? (
            <Link className="button button-primary" href="/tasks/new">
              + Tạo công việc
            </Link>
          ) : undefined
        }
      />

      {errorInfo ? (
        <TaskErrorPanel
          error={errorInfo}
          backHref="/workspaces"
          backLabel="← Danh sách Workspace"
          retryHref="/tasks"
          clearFilterHref="/tasks"
        />
      ) : (
        <section className="panel panel-fill">
          <div className="section-header">
            <div>
              <h2>Tất cả công việc</h2>
              <span className="count-label">{pageData.total} công việc</span>
            </div>
          </div>
          <TaskListView
            pageData={pageData}
            query={query}
            teams={options.teams}
            canCreate={canCreate}
          />
        </section>
      )}
    </AppShell>
  );
}
