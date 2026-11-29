import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import { isWorkspaceManager, requireWorkspace } from "@/lib/auth/server";
import { TaskErrorPanel } from "@/components/task/task-error-panel";
import { TaskForm } from "@/components/task/task-form";
import { getWorkspaceFormOptions } from "@/components/task/workspace-options";
import { CheckSquare, Users, ShieldAlert, ArrowLeft } from "lucide-react";
import "@/components/task-crud.css";

export default async function NewTaskPage() {
  const workspace = await requireWorkspace();
  const canCreate = await isWorkspaceManager(workspace.id);

  if (!canCreate) {
    return (
      <AppShell>
        <PageHeading
          eyebrow="ĐIỀU HÀNH / KHỞI TẠO CÔNG VIỆC"
          title="Không có quyền tạo công việc"
          description="Chỉ Manager của workspace mới có quyền khởi tạo công việc mới."
          action={
            <Link className="button button-secondary" href="/tasks">
              <ArrowLeft size={14} />
              <span>Danh sách công việc</span>
            </Link>
          }
        />
        <TaskErrorPanel
          error={{
            status: 403,
            code: "FORBIDDEN",
            message: "Tài khoản của bạn ở vai trò Member nên không có quyền tạo công việc mới.",
            fields: {},
          }}
          backHref="/tasks"
          backLabel="← Quay lại danh sách công việc"
        />
      </AppShell>
    );
  }

  const options = await getWorkspaceFormOptions(workspace.id);

  return (
    <AppShell>
      <PageHeading
        eyebrow="ĐIỀU HÀNH / KHỞI TẠO CÔNG VIỆC"
        title="Tạo công việc & Phân công trách nhiệm"
        description="Mỗi công việc có duy nhất một người phê duyệt (A), trạng thái khởi đầu Chờ thực hiện (0%) và phương thức nhận việc rõ ràng theo quy chuẩn RACI."
        action={
          <Link className="button button-secondary" href="/tasks">
            <ArrowLeft size={14} />
            <span>Danh sách công việc</span>
          </Link>
        }
      />

      <div className="two-column-layout">
        {/* Real Task Creation Form */}
        <div style={{ flex: "1 1 60%", minWidth: 0 }}>
          <TaskForm mode="create" options={options} cancelHref="/tasks" />
        </div>

        {/* RACI Guidance Column */}
        <aside className="panel new-task-guide-aside" aria-label="Hướng dẫn phân công">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <div>
              <p className="eyebrow">HƯỚNG DẪN & QUY CHUẨN</p>
              <h2>Quy chuẩn phân công RACI</h2>
            </div>
          </div>

          <div className="flex flex-col gap-3.5 mb-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <div className="p-3 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-100 dark:border-sky-900/50">
              <div className="flex items-center gap-2 text-sky-700 dark:text-sky-300 font-bold mb-1">
                <CheckSquare size={15} />
                <span>Quy tắc duy nhất 01 Accountable (A)</span>
              </div>
              <p className="m-0">
                Mỗi công việc luôn có duy nhất một <strong>Accountable (A)</strong> chịu trách nhiệm cao nhất, có quyền nghiệm thu hoặc yêu cầu sửa đổi. A phải là Manager ACTIVE của workspace và thành viên ACTIVE của nhóm phụ trách.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/50">
              <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300 font-bold mb-1">
                <Users size={15} />
                <span>Quyền thực hiện (R) phát sinh</span>
              </div>
              <p className="m-0">
                Vai trò <strong>Responsible (R)</strong> chỉ được xác lập khi thành viên nhận lời mời trực tiếp (Direct) hoặc được Quản lý phê duyệt nhận việc (Open Work). Tạo task chưa gán R ngay lập tức.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-900/50">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold mb-1">
                <ShieldAlert size={15} />
                <span>Kiểm soát hạn chót (Fixed vs Flexible)</span>
              </div>
              <p className="m-0">
                Hạn <strong>Cố định (Fixed)</strong> yêu cầu bắt buộc ghi rõ lý do khi điều chỉnh thời hạn hoặc đổi loại hạn ở lần cập nhật tiếp theo. Hạn <strong>Linh hoạt (Flexible)</strong> có thể điều chỉnh theo tiến độ thực tế.
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <p className="m-0">
              💡 <em>Lưu ý:</em> Nhóm phụ trách và Người phê duyệt (A) được xác định ngay khi tạo và không thể đổi trực tiếp qua biểu mẫu chỉnh sửa thông thường.
            </p>
          </div>
        </aside>
      </div>
    </AppShell>
  );
}
