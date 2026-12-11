import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import { TaskErrorPanel } from "@/components/task/task-error-panel";
import { toTaskErrorInfo } from "@/components/task/errors";
import { formatDateTimeVn, priorityLabel } from "@/components/task/task-format";
import { requireAccount, requireWorkspace } from "@/lib/auth/server";
import { listTasksServer } from "@/lib/task/server";
import type { TaskPage } from "@/lib/task/contract";
import "@/components/task-crud.css";

export const instant = false;

function parsePage(raw: string | undefined): number {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return 1;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : 1;
}

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const workspace = await requireWorkspace();
  const account = await requireAccount();
  const params = await searchParams;
  const page = parsePage(params.page);
  const pageSize = 20;

  let pageData: TaskPage | null = null;
  let errorInfo = null;

  try {
    pageData = await listTasksServer({
      workspaceId: workspace.id,
      status: "REVIEW",
      page,
      pageSize,
    });
  } catch (error) {
    errorInfo = toTaskErrorInfo(error);
  }

  return (
    <AppShell>
      <PageHeading
        eyebrow="NGHIỆM THU CÔNG VIỆC"
        title="Hàng chờ nghiệm thu"
        description="Danh sách công việc đang ở trạng thái chờ nghiệm thu theo quyền truy cập của bạn. Mở chi tiết công việc để xem hoặc thực hiện nghiệm thu nếu bạn là người phê duyệt (A)."
        action={
          <Link className="button button-secondary" href="/tasks?status=REVIEW">
            Xem toàn bộ Task REVIEW
          </Link>
        }
      />

      {errorInfo ? (
        <TaskErrorPanel
          error={errorInfo}
          backHref="/tasks"
          backLabel="← Danh sách công việc"
          retryHref="/review"
        />
      ) : (
        <section className="panel" aria-labelledby="review-queue-heading">
          <div className="section-header">
            <div>
              <p className="eyebrow">TRẠNG THÁI REVIEW</p>
              <h2 id="review-queue-heading">Công việc chờ nghiệm thu ({pageData?.total ?? 0})</h2>
              {pageData && (
                <p className="helper-note" style={{ margin: "4px 0 0" }}>
                  Trang {pageData.page} · Đang hiển thị {pageData.items.length} / {pageData.total} công việc
                </p>
              )}
            </div>
          </div>

          {!pageData || pageData.items.length === 0 ? (
            <p className="helper-note" style={{ margin: 0, padding: "16px 0" }}>
              {page > 1
                ? "Trang này không có công việc nào. Hãy quay lại trang trước hoặc xem toàn bộ trên danh sách công việc."
                : "Hiện không có công việc nào đang chờ nghiệm thu trong phạm vi được xem."}
            </p>
          ) : (
            <div className="task-table-wrap">
              <table className="task-table">
                <thead>
                  <tr>
                    <th>Công việc</th>
                    <th>Nhóm</th>
                    <th>Độ ưu tiên</th>
                    <th>Người phê duyệt (A)</th>
                    <th>Hạn hoàn thành (GMT+7)</th>
                    <th style={{ textAlign: "right" }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pageData.items.map((task) => {
                    const isAccountable = task.accountableUserId === account.id;
                    return (
                      <tr key={task.id}>
                        <td>
                          <Link href={`/tasks/${task.id}`} className="task-title-link">
                            {task.title}
                          </Link>
                        </td>
                        <td>{task.teamName}</td>
                        <td>{priorityLabel(task.priority)}</td>
                        <td>{task.accountableUser?.displayName ?? "Chưa chỉ định"}</td>
                        <td>{formatDateTimeVn(task.deadlineAt)}</td>
                        <td style={{ textAlign: "right" }}>
                          <Link
                            className={isAccountable ? "button button-primary" : "button button-secondary"}
                            href={`/tasks/${task.id}`}
                          >
                            {isAccountable ? "Mở & nghiệm thu" : "Xem chi tiết"}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {pageData && pageData.total > pageData.pageSize && (
            <div className="section-header" style={{ marginTop: 16, marginBottom: 0 }}>
              <span className="helper-note">
                Trang {pageData.page} · Tổng {pageData.total} công việc chờ nghiệm thu
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                {pageData.page > 1 ? (
                  <Link className="button button-secondary" href={`/review?page=${pageData.page - 1}`}>
                    Trang trước
                  </Link>
                ) : (
                  <span className="button button-secondary" aria-disabled="true" style={{ opacity: 0.5, pointerEvents: "none" }}>
                    Trang trước
                  </span>
                )}
                {pageData.page * pageData.pageSize < pageData.total ? (
                  <Link className="button button-secondary" href={`/review?page=${pageData.page + 1}`}>
                    Trang sau
                  </Link>
                ) : (
                  <span className="button button-secondary" aria-disabled="true" style={{ opacity: 0.5, pointerEvents: "none" }}>
                    Trang sau
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </AppShell>
  );
}
