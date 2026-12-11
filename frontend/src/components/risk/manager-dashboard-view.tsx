"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TaskApiError } from "@/lib/task/errors";
import { loadManagerDashboard } from "@/lib/risk/client";
import type { ManagerDashboard } from "@/lib/risk/contract";
import { formatRiskStatus, formatWorkloadMetric, resolveDashboardPanelState } from "@/lib/risk/dashboard-view";

function pillClass(tone: ReturnType<typeof formatRiskStatus>["tone"]): string {
  if (tone === "high") return "risk-pill risk-high";
  if (tone === "medium") return "risk-pill risk-medium";
  if (tone === "low") return "risk-pill risk-low";
  if (tone === "stale") return "risk-pill risk-warning";
  return "risk-pill";
}

export function ManagerDashboardView({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = useState<ManagerDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const n = ++seq.current;
    let disposed = false;

    loadManagerDashboard(workspaceId, page)
      .then((res) => {
        if (disposed || n !== seq.current) return;
        setData(res);
        setError(null);
      })
      .catch((e) => {
        if (disposed || n !== seq.current) return;
        setData(null);
        if (e instanceof TaskApiError && e.status === 403) {
          setError("Chỉ Trưởng nhóm (Manager) mới được xem Tổng quan điều hành.");
        } else {
          setError("Không tải được dữ liệu tổng quan điều hành. Vui lòng thử lại.");
        }
      });

    return () => {
      disposed = true;
      seq.current += 1;
    };
  }, [workspaceId, page, reload]);

  const panelState = resolveDashboardPanelState(data, error, (d) => d.tasks.length === 0);

  return (
    <div className="risk-workspace">
      <section className="panel" aria-labelledby="mgr-overview-title">
        <div className="risk-heading">
          <div>
            <h2 id="mgr-overview-title">Chỉ số điều hành Workspace</h2>
            <p className="risk-hint">Số liệu tổng hợp trực tiếp từ API điều hành của Manager.</p>
          </div>
          <div className="risk-actions">
            <button
              className="button button-secondary"
              onClick={() => {
                setData(null);
                setError(null);
                setReload((v) => v + 1);
              }}
            >
              Tải lại số liệu
            </button>
            <Link className="button button-primary" href="/risk">
              Mở Kiểm soát rủi ro &amp; AI
            </Link>
          </div>
        </div>

        {panelState === "error" && <p role="alert" className="risk-error">{error}</p>}
        {panelState === "loading" && <p role="status">Đang tải dữ liệu tổng quan điều hành…</p>}

        {data && !error && (
          <>
            <div className="risk-metrics-grid" aria-label="Trạng thái công việc">
              <div className="risk-metric-card"><span>Chờ thực hiện</span><strong>{data.countsByStatus.TO_DO ?? 0}</strong></div>
              <div className="risk-metric-card"><span>Đang thực hiện</span><strong>{data.countsByStatus.IN_PROGRESS ?? 0}</strong></div>
              <div className="risk-metric-card"><span>Đang bị nghẽn</span><strong>{data.countsByStatus.BLOCKED ?? 0}</strong></div>
              <div className="risk-metric-card"><span>Chờ nghiệm thu</span><strong>{data.awaitingReviewCount}</strong></div>
              <div className="risk-metric-card"><span>Hoàn thành</span><strong>{data.countsByStatus.DONE ?? 0}</strong></div>
              <div className="risk-metric-card"><span>Milestone sẵn sàng</span><strong>{data.milestoneReadyCount}</strong></div>
              <div className="risk-metric-card"><span>Đơn xin rút chờ duyệt</span><strong>{data.pendingWithdrawalRequestCount}</strong></div>
              <div className="risk-metric-card"><span>Định mức chờ duyệt</span><strong>{data.pendingCapacityApprovalCount}</strong></div>
              <div className="risk-metric-card"><span>Đơn Open Work chờ duyệt</span><strong>{data.pendingOpenWorkRequestCount}</strong></div>
            </div>

            <div className="risk-workload-box">
              <h3>Tổng hợp rủi ro &amp; quá tải</h3>
              <p className="risk-hint">
                Số đếm cao/trung bình/thấp tính theo bản đánh giá gần nhất của các công việc mở (có thể gồm bản đã cũ).
              </p>
              <div className="risk-metrics-grid" aria-label="Tổng hợp rủi ro">
                <div className="risk-metric-card"><span>Rủi ro cao (gần nhất)</span><strong>{data.countsByRiskLevel.HIGH}</strong></div>
                <div className="risk-metric-card"><span>Rủi ro trung bình (gần nhất)</span><strong>{data.countsByRiskLevel.MEDIUM}</strong></div>
                <div className="risk-metric-card"><span>Rủi ro thấp (gần nhất)</span><strong>{data.countsByRiskLevel.LOW}</strong></div>
                <div className="risk-metric-card"><span>Chưa có đánh giá hiện hành</span><strong>{data.riskNotCurrentTaskCount}</strong></div>
                <div className="risk-metric-card"><span>Đánh giá một phần</span><strong>{data.partialCoverageTaskCount}</strong></div>
              </div>

              {data.overloadedMembers.length === 0 ? (
                <p className="risk-hint">Không có thành viên quá tải (&gt;100%) trong phạm vi hiện tại.</p>
              ) : (
                <div className="risk-workload-list">
                  {data.overloadedMembers.map((m) => (
                    <div className="risk-workload-item" key={`${m.subjectUserId}-${m.horizonAt}`}>
                      <strong>{m.displayName || "Thành viên"}</strong>
                      <span>Tải: {formatWorkloadMetric(m.workloadRatioPercent, "percent")} · {m.affectedTaskCount} công việc</span>
                      <span className="risk-hint">
                        Mốc {new Date(m.horizonAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {(panelState === "empty" || panelState === "ready") && data && (
        <section className="panel" aria-labelledby="mgr-tasks-title">
          <div className="risk-heading">
            <div>
              <h2 id="mgr-tasks-title">Công việc trong Workspace ({data.total})</h2>
              <p className="risk-hint">Mở chi tiết công việc để giao việc, nghiệm thu hoặc xem đánh giá rủi ro.</p>
            </div>
            <Link className="button button-secondary" href="/review">
              Mở hàng chờ nghiệm thu
            </Link>
          </div>

          {panelState === "empty" ? (
            <p className="risk-hint">Chưa có công việc nào trong Workspace.</p>
          ) : (
            <div className="risk-task-list">
              {data.tasks.map((t) => {
                const status = formatRiskStatus(t.risk, t.status);
                return (
                  <Link href={`/tasks/${t.id}`} key={t.id} className="risk-task-link">
                    <strong>{t.title}</strong>
                    <span>{t.teamName}</span>
                    <span className={pillClass(status.tone)}>{status.label}</span>
                  </Link>
                );
              })}
            </div>
          )}

          <div className="risk-heading">
            <span className="risk-hint">
              Trang {data.page} · {data.tasks.length} công việc trên trang / {data.total} công việc
            </span>
            <div className="risk-actions">
              <button
                className="button button-secondary"
                disabled={page <= 1}
                onClick={() => {
                  setData(null);
                  setPage((v) => v - 1);
                }}
              >
                Trang trước
              </button>
              <button
                className="button button-secondary"
                disabled={page * data.pageSize >= data.total}
                onClick={() => {
                  setData(null);
                  setPage((v) => v + 1);
                }}
              >
                Trang sau
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
