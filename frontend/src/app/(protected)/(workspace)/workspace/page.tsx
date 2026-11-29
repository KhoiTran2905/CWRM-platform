import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import {
  accessToken,
  backendRequest,
  isWorkspaceManager,
  requireWorkspace,
} from "@/lib/auth/server";
import { listTasksServer } from "@/lib/task/server";
import type { Task } from "@/lib/task/contract";
import {
  FolderKanban,
  Clock,
  AlertCircle,
  ShieldAlert,
  Users,
  CheckSquare,
  Search,
  UserCheck,
  Plus,
  ArrowRight,
  TrendingUp,
} from "lucide-react";

export default async function WorkspaceHome() {
  const workspace = await requireWorkspace();
  const [canCreate, token] = await Promise.all([
    isWorkspaceManager(workspace.id),
    accessToken(),
  ]);

  let tasks: Task[] = [];
  let totalTasks = 0;
  let tasksLoadFailed = false;
  let teamCount: number | null = null;
  // pageSize tối đa 100; các chỉ số tính trên tập đã tải, không phải toàn dự án
  const PREVIEW_PAGE_SIZE = 100;

  try {
    const pageData = await listTasksServer({
      workspaceId: workspace.id,
      page: 1,
      pageSize: PREVIEW_PAGE_SIZE,
    });
    tasks = pageData.items ?? [];
    totalTasks = pageData.total ?? tasks.length;
  } catch (error) {
    console.error("[workspace] Failed to load tasks:", error);
    tasksLoadFailed = true;
  }

  if (token) {
    try {
      const teamsRes = await backendRequest<{ total?: number; items?: unknown[] }>(
        `/workspaces/${encodeURIComponent(workspace.id)}/teams?pageSize=100`,
        { token },
      );
      teamCount =
        typeof teamsRes?.total === "number"
          ? teamsRes.total
          : Array.isArray(teamsRes?.items)
            ? teamsRes.items.length
            : null;
    } catch {
      teamCount = null;
    }
  }

  const inProgress = tasks.filter((t) => t.status === "IN_PROGRESS");
  const blocked = tasks.filter((t) => t.status === "BLOCKED");
  const awaitingReview = tasks.filter((t) => t.status === "REVIEW");
  const doneTasks = tasks.filter((t) => t.status === "DONE");
  const highRisk = tasks.filter((t) => t.risk?.riskLevel === "HIGH");
  const hasAnyRiskEvaluated = tasks.some((t) => t.risk !== null);

  // Chỉ số tính trên tập đã tải (tối đa PREVIEW_PAGE_SIZE task).
  // Khi có hơn PREVIEW_PAGE_SIZE task hoặc Member chỉ thấy task của team mình,
  // hiển thị rõ giới hạn để không gây hiểu nhầm đây là chỉ số toàn dự án.
  const loadedCount = tasks.length;
  const isPartial = totalTasks > loadedCount;

  const progressPercent =
    loadedCount > 0
      ? Math.round(tasks.reduce((sum, t) => sum + t.progress, 0) / loadedCount)
      : 0;

  return (
    <AppShell>
      <PageHeading
        eyebrow="KHÔNG GIAN LÀM VIỆC DỰ ÁN"
        title={workspace.name}
        description="Bàn làm việc điều hành dự án: theo dõi tiến độ tổng thể, quản lý phân công RACI và giám sát công việc."
        action={
          <div className="button-row">
            <Link href="/workspaces" className="button button-secondary">
              Đổi Workspace
            </Link>
            {canCreate ? (
              <Link href="/tasks/new" className="button button-primary">
                <Plus size={15} />
                <span>Tạo công việc</span>
              </Link>
            ) : null}
          </div>
        }
      />

      {/* Project Hero Banner with Visual Progress Bar */}
      <section className="panel modern-project-hero">
        <div className="hero-top-row">
          <div className="hero-title-area">
            <div className="flex items-center gap-2 mb-1">
              <span
                className={`status-pill ${
                  totalTasks > 0 ? "status-pill-success" : "status-pill-info"
                }`}
              >
                <span className="status-pill-dot" />
                {tasksLoadFailed
                  ? "Chưa tải được dữ liệu"
                  : totalTasks > 0
                    ? "Đang vận hành"
                    : "Chưa có công việc"}
              </span>
            </div>
            <h2>{workspace.name}</h2>
            <p>
              Không gian điều hành công việc, phân công RACI và theo dõi tiến độ thực tế theo dữ liệu hệ thống.
            </p>
          </div>

          <div className="hero-stats-group">
            <div className="hero-stat-card">
              <div className="hero-stat-icon text-sky-500 bg-sky-500/10">
                <TrendingUp size={18} />
              </div>
              <div className="hero-stat-body">
                <span className="hero-stat-label">
                  {isPartial ? `Tiến độ trung bình (${loadedCount} công việc)` : "Tiến độ trung bình"}
                </span>
                <strong className="hero-stat-value text-sky-600 dark:text-sky-400">
                  {tasksLoadFailed ? "—" : `${progressPercent}%`}
                </strong>
              </div>
            </div>

            <div className="hero-stat-card">
              <div className="hero-stat-icon text-indigo-500 bg-indigo-500/10">
                <Users size={18} />
              </div>
              <div className="hero-stat-body">
                <span className="hero-stat-label">Nhóm hoạt động</span>
                <strong className="hero-stat-value text-slate-800 dark:text-slate-100">
                  {teamCount === null ? "—" : `${teamCount} nhóm`}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Visual Progress Bar Strip */}
        <div className="hero-progress-container">
          <div className="flex justify-between items-center text-xs mb-1.5 font-medium text-slate-600 dark:text-slate-300">
            <span>
              {isPartial
                ? `Tiến độ trung bình (${loadedCount} / ${totalTasks} công việc được tải)`
                : "Tiến độ thực tế trong phạm vi được xem"}
            </span>
            <span>
              {tasksLoadFailed
                ? "Chưa có dữ liệu công việc"
                : totalTasks > 0
                  ? `${doneTasks.length}${isPartial ? `+` : ""} / ${totalTasks} công việc đã hoàn thành`
                  : "0 / 0 công việc"}
            </span>
          </div>
          <div className="hero-progress-track">
            <div
              className="hero-progress-fill"
              style={{ width: `${progressPercent}%` }}
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        </div>
      </section>

      {/* KPI Metric Cards */}
      <section className="modern-kpi-grid" aria-label="Chỉ số dự án">
        <div className="kpi-card">
          <div className="kpi-icon-wrapper bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
            <FolderKanban size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">Tổng số công việc</span>
            <strong className="kpi-number">{tasksLoadFailed ? "—" : totalTasks}</strong>
            <small className="kpi-hint">
              {tasksLoadFailed
                ? "Chưa tải được dữ liệu"
                : isPartial
                  ? `Đang hiển thị ${loadedCount} / ${totalTasks} công việc`
                  : "Theo dữ liệu trong phạm vi được xem"}
            </small>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon-wrapper bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
            <Clock size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">Đang thực hiện</span>
            <strong className="kpi-number text-blue-600 dark:text-blue-400">
              {tasksLoadFailed ? "—" : inProgress.length}
            </strong>
            <small className="kpi-hint">Công việc đang triển khai</small>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon-wrapper bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <AlertCircle size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">Đang nghẽn</span>
            <strong className={`kpi-number ${blocked.length ? "text-amber-600 dark:text-amber-400" : ""}`}>
              {tasksLoadFailed ? "—" : blocked.length}
            </strong>
            <small className="kpi-hint">
              {tasksLoadFailed ? "Chưa có dữ liệu" : blocked.length ? "Cần hỗ trợ tháo gỡ" : "Chưa ghi nhận trở ngại"}
            </small>
          </div>
        </div>

        <div className="kpi-card kpi-card-danger">
          <div className="kpi-icon-wrapper bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
            <ShieldAlert size={20} />
          </div>
          <div className="kpi-content">
            <span className="kpi-label">Rủi ro cao</span>
            <strong className="kpi-number text-rose-600 dark:text-rose-400">
              {tasksLoadFailed || !hasAnyRiskEvaluated ? "—" : highRisk.length}
            </strong>
            <small className="kpi-hint">
              {tasksLoadFailed || !hasAnyRiskEvaluated
                ? "Chưa có dữ liệu đánh giá"
                : highRisk.length
                  ? "Cần xử lý hạn chót"
                  : "Chưa có cảnh báo cao"}
            </small>
          </div>
        </div>
      </section>

      {/* Main Grid: Quick Actions & Priority Tasks */}
      <div className="modern-ws-grid">
        <div className="ws-col">
          <section className="panel flex-1">
            <div className="section-header">
              <div>
                <p className="eyebrow">HÀNH ĐỘNG NHANH</p>
                <h2>Tác nghiệp điều hành</h2>
              </div>
            </div>
            <div className="hub-quick-grid">
              <Link href="/tasks" className="hub-action-card">
                <div className="hub-action-icon text-sky-500 bg-sky-500/10">
                  <CheckSquare size={20} />
                </div>
                <strong>Quản lý công việc</strong>
                <span>Toàn bộ công việc &amp; RACI</span>
              </Link>

              <Link href="/review" className="hub-action-card">
                <div className="hub-action-icon text-indigo-500 bg-indigo-500/10">
                  <Search size={20} />
                </div>
                <strong>Nghiệm thu</strong>
                <span>
                  {tasksLoadFailed ? "Chưa có dữ liệu" : `${awaitingReview.length} công việc chờ duyệt`}
                </span>
              </Link>

              <Link href="/risk" className="hub-action-card">
                <div className="hub-action-icon text-amber-500 bg-amber-500/10">
                  <ShieldAlert size={20} />
                </div>
                <strong>Kiểm soát rủi ro AI</strong>
                <span>Chẩn đoán &amp; bằng chứng</span>
              </Link>

              <Link href="/my-work" className="hub-action-card">
                <div className="hub-action-icon text-emerald-500 bg-emerald-500/10">
                  <UserCheck size={20} />
                </div>
                <strong>Nhiệm vụ trực tiếp</strong>
                <span>Bàn giao &amp; nhận việc</span>
              </Link>
            </div>
          </section>
        </div>

        <div className="ws-col">
          <section className="panel flex-1">
            <div className="section-header">
              <div>
                <p className="eyebrow">TIẾN ĐỘ THỰC TẾ</p>
                <h2>
                  {tasksLoadFailed
                    ? "Danh sách công việc"
                    : isPartial
                      ? `Công việc trong phạm vi được xem (${loadedCount} / ${totalTasks})`
                      : `Công việc trong dự án (${totalTasks})`}
                </h2>
              </div>
              <Link href="/tasks" className="text-link flex items-center gap-1 text-xs">
                <span>Xem tất cả</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            <div className="ws-scroll-area">
              {tasksLoadFailed ? (
                <div className="empty-workspace-state">
                  <div className="empty-icon-circle">
                    <AlertCircle size={32} />
                  </div>
                  <h3>Chưa tải được danh sách công việc</h3>
                  <p>
                    Không thể lấy dữ liệu công việc từ máy chủ lúc này. Bạn có thể mở danh sách công việc để thử lại.
                  </p>
                  <Link href="/tasks" className="button button-secondary">
                    Mở danh sách công việc
                  </Link>
                </div>
              ) : tasks.length === 0 ? (
                <div className="empty-workspace-state">
                  <div className="empty-icon-circle">
                    <FolderKanban size={32} />
                  </div>
                  <h3>
                    {canCreate
                      ? "Chưa có công việc nào trong dự án này"
                      : "Chưa có công việc nào trong phạm vi được xem"}
                  </h3>
                  <p>
                    {canCreate ? (
                      <>
                        Không gian <strong>&quot;{workspace.name}&quot;</strong> hiện chưa có công việc nào.
                      </>
                    ) : (
                      <>
                        Hiện chưa có công việc nào thuộc nhóm của bạn trong không gian{" "}
                        <strong>&quot;{workspace.name}&quot;</strong>.
                      </>
                    )}
                  </p>
                  {canCreate ? (
                    <Link href="/tasks/new" className="button button-primary">
                      <Plus size={15} />
                      <span>Tạo công việc đầu tiên</span>
                    </Link>
                  ) : null}
                </div>
              ) : (
                tasks.map((task) => (
                  <Link href={`/tasks/${task.id}`} className="modern-task-row" key={task.id}>
                    <div className="task-row-left">
                      <div className="task-row-details">
                        <span className="task-row-title">{task.title}</span>
                        <span className="task-row-meta">
                          {task.teamName} · Tiến độ: {task.progress}%
                        </span>
                      </div>
                    </div>
                    <StatusBadge value={task.status} />
                  </Link>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
