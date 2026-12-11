import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import { ManagerDashboardView } from "@/components/risk/manager-dashboard-view";
import { isWorkspaceManager, requireWorkspace } from "@/lib/auth/server";
import "@/components/risk/risk.css";
import "@/components/task-crud.css";

export const instant = false;

export default async function ManagerPage() {
  const workspace = await requireWorkspace();
  const manager = await isWorkspaceManager(workspace.id);

  return (
    <AppShell>
      <PageHeading
        eyebrow="TỔNG QUAN ĐIỀU HÀNH"
        title="Bàn làm việc Trưởng nhóm"
        description="Theo dõi tiến độ công việc, hàng chờ duyệt, quá tải nhân sự và mức rủi ro hiện hành trong Workspace."
        action={
          manager ? (
            <Link className="button button-primary" href="/tasks/new">
              + Tạo công việc
            </Link>
          ) : undefined
        }
      />

      {!manager ? (
        <section className="panel" role="alert">
          <h2>Không có quyền truy cập Tổng quan điều hành</h2>
          <p className="helper-note">
            Màn hình này dành cho Trưởng nhóm (Manager). Bạn có thể xem công việc được giao hoặc bảng rủi ro cá nhân.
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
            <Link className="button button-primary" href="/tasks">
              Danh sách công việc
            </Link>
            <Link className="button button-secondary" href="/risk">
              Kiểm soát rủi ro &amp; AI
            </Link>
          </div>
        </section>
      ) : (
        <ManagerDashboardView workspaceId={workspace.id} />
      )}
    </AppShell>
  );
}
