import Link from "next/link";
import { AlertTriangle, FilterX, LockKeyhole, SearchX, WifiOff } from "lucide-react";
import type { TaskErrorInfo } from "@/components/task/errors";
import { formatUnsupportedFilterNames } from "@/lib/task/permissions";

export function TaskErrorPanel({
  error,
  backHref = "/tasks",
  backLabel = "← Danh sách công việc",
  retryHref,
  clearFilterHref,
}: {
  error: TaskErrorInfo;
  backHref?: string;
  backLabel?: string;
  retryHref?: string;
  clearFilterHref?: string;
}) {
  const forbidden = error.status === 403;
  const notFound = error.status === 404;
  const unavailable = error.status === 0 || error.status >= 500;
  const filterUnavailable = error.code === "FILTER_NOT_AVAILABLE";
  const unsupportedLabels = formatUnsupportedFilterNames(error.unsupportedFilters);
  const Icon = forbidden
    ? LockKeyhole
    : notFound
      ? SearchX
      : filterUnavailable
        ? FilterX
        : unavailable
          ? WifiOff
          : AlertTriangle;
  const title = forbidden
    ? "Bạn không có quyền truy cập"
    : notFound
      ? "Không tìm thấy dữ liệu"
      : filterUnavailable
        ? "Bộ lọc chưa sẵn sàng"
        : unavailable
          ? "Chưa kết nối được dịch vụ"
          : "Không thể hoàn tất yêu cầu";

  return (
    <section className="panel task-state-panel" role="alert">
      <div className="task-state-icon">
        <Icon size={22} />
      </div>
      <div className="task-state-copy">
        <p className="eyebrow">Trạng thái yêu cầu</p>
        <h2>{title}</h2>
        <p>
          {filterUnavailable
            ? unsupportedLabels.length > 0
              ? `Bộ lọc "${unsupportedLabels.join(", ")}" hiện chưa dùng được trên hệ thống. Bạn có thể bỏ lọc để xem danh sách công việc.`
              : "Tiêu chí lọc bạn đang chọn hiện chưa dùng được trên hệ thống. Bạn có thể bỏ lọc để xem danh sách công việc."
            : error.message}
        </p>
        {error.code === "VERSION_CONFLICT" ? (
          <p className="helper-note">
            Dữ liệu đã được người khác cập nhật trước đó. Hãy tải lại trang để nhận dữ liệu mới
            nhất trước khi lưu.
          </p>
        ) : null}
        <div className="button-row task-state-actions">
          {filterUnavailable ? (
            <Link className="button button-primary" href={clearFilterHref ?? backHref}>
              <FilterX size={14} />
              <span>Bỏ lọc</span>
            </Link>
          ) : (
            <>
              {retryHref ? (
                <Link className="button button-primary" href={retryHref}>
                  Thử lại
                </Link>
              ) : null}
              <Link className="button button-secondary" href={backHref}>
                {backLabel}
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
