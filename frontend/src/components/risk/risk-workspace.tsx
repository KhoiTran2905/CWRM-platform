"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { getTask } from "@/lib/task/client";
import type { Task } from "@/lib/task/contract";
import { loadAlerts, loadManagerDashboard, loadMyWorkDashboard, markAlertRead } from "@/lib/risk/client";
import type { ManagerDashboard, MyWorkDashboard, Page, RiskAlert } from "@/lib/risk/contract";
import { formatRiskStatus, formatWorkloadMetric, groupAlertsByRootCause, resolveDashboardPanelState } from "@/lib/risk/dashboard-view";
import { uuid } from "@/lib/risk/validation";
import { RiskTaskPanel } from "./risk-task-panel";

function pillClass(tone: ReturnType<typeof formatRiskStatus>["tone"]): string {
  if (tone === "high") return "risk-pill risk-high";
  if (tone === "medium") return "risk-pill risk-medium";
  if (tone === "low") return "risk-pill risk-low";
  if (tone === "stale") return "risk-pill risk-warning";
  return "risk-pill";
}

export function RiskWorkspace({ workspaceId, isManager, initialTaskId }: { workspaceId: string; isManager: boolean; initialTaskId?: string }) {
  const [managerDash, setManagerDash] = useState<ManagerDashboard | null>(null);
  const [memberDash, setMemberDash] = useState<MyWorkDashboard | null>(null);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<Page<RiskAlert> | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [alertPage, setAlertPage] = useState(1);
  const [alertReload, setAlertReload] = useState(0);
  const [reading, setReading] = useState<string | null>(null);
  const seq = useRef(0);
  const alertSeq = useRef(0);

  const clearPrivateData = useCallback(() => {
    seq.current += 1;
    alertSeq.current += 1;
    setManagerDash(null);
    setMemberDash(null);
    setTask(null);
    setAlerts(null);
    setError("Quyền truy cập có thể đã thay đổi. Hãy tải lại bảng điều khiển.");
    setAlertError("Hãy tải lại cảnh báo để kiểm tra quyền truy cập hiện tại.");
  }, []);

  useEffect(() => {
    const n = ++seq.current;
    let disposed = false;
    const dashPromise = isManager ? loadManagerDashboard(workspaceId, page) : loadMyWorkDashboard(workspaceId, page);
    const taskPromise = initialTaskId && uuid(initialTaskId) ? getTask(initialTaskId) : Promise.resolve(null);

    Promise.all([dashPromise, taskPromise])
      .then(([dash, selected]) => {
        if (disposed || n !== seq.current) return;
        if (isManager) {
          setManagerDash(dash as ManagerDashboard);
          setMemberDash(null);
        } else {
          setMemberDash(dash as MyWorkDashboard);
          setManagerDash(null);
        }
        setTask(selected);
        setError(initialTaskId && !uuid(initialTaskId) ? "Mã công việc không hợp lệ." : null);
      })
      .catch(() => {
        if (disposed || n !== seq.current) return;
        setManagerDash(null);
        setMemberDash(null);
        setTask(null);
        setError("Không tải được dữ liệu rủi ro hoặc bạn không còn quyền xem. Vui lòng thử lại.");
      });

    return () => {
      disposed = true;
      seq.current += 1;
    };
  }, [workspaceId, isManager, page, reload, initialTaskId]);

  useEffect(() => {
    const n = ++alertSeq.current;
    loadAlerts(workspaceId, alertPage)
      .then((d) => {
        if (n === alertSeq.current) {
          setAlerts(d);
          setAlertError(null);
        }
      })
      .catch(() => {
        if (n === alertSeq.current) {
          setAlerts(null);
          setAlertError("Không tải được cảnh báo. Vui lòng thử lại.");
        }
      });
    return () => {
      alertSeq.current += 1;
    };
  }, [workspaceId, alertPage, alertReload]);

  function refreshDashboard() {
    setManagerDash(null);
    setMemberDash(null);
    setTask(null);
    setError(null);
    setReload((v) => v + 1);
  }

  async function readAlert(id: string) {
    if (reading) return;
    setReading(id);
    try {
      await markAlertRead(id);
      setAlerts(null);
      setAlertReload((v) => v + 1);
    } catch {
      setAlerts(null);
      setAlertError("Chưa đánh dấu được cảnh báo hoặc quyền truy cập đã thay đổi.");
    } finally {
      setReading(null);
    }
  }

  const dashTasks = isManager ? managerDash?.tasks : memberDash?.myTasks.items;
  const dashTotal = isManager ? (managerDash?.total ?? 0) : (memberDash?.myTasks.total ?? 0);
  const dashPage = isManager ? (managerDash?.page ?? 1) : (memberDash?.myTasks.page ?? 1);
  const dashPageSize = isManager ? (managerDash?.pageSize ?? 10) : (memberDash?.myTasks.pageSize ?? 10);
  const dashState = resolveDashboardPanelState(isManager ? managerDash : memberDash, error, () => (dashTasks?.length ?? 0) === 0);
  const alertState = resolveDashboardPanelState(alerts, alertError, (a) => a.items.length === 0);

  return (
    <div className="risk-workspace">
      {task && <RiskTaskPanel key={task.id} taskId={task.id} title={task.title} isManager={isManager} onDenied={clearPrivateData} />}

      <section className="panel" aria-labelledby="risk-list-title">
        <div className="risk-heading">
          <div>
            <h2 id="risk-list-title">{isManager ? "Bảng điều khiển rủi ro quản lý" : "Rủi ro và tải công việc của tôi"}</h2>
            <p className="risk-hint">
              {isManager ? "Tổng hợp theo quyền quản lý Workspace." : "Chỉ hiển thị công việc, mức tải và rủi ro trong phạm vi của bạn."}
            </p>
          </div>
          <button className="button button-secondary" onClick={refreshDashboard}>Tải lại dữ liệu</button>
        </div>

        {dashState === "error" && <p role="alert" className="risk-error">{error}</p>}
        {dashState === "loading" && <p role="status">Đang tải dữ liệu rủi ro…</p>}

        {isManager && managerDash && !error && (
          <>
            <p className="risk-hint">Số đếm cao/trung bình/thấp tính theo bản đánh giá gần nhất của các công việc mở (có thể gồm bản đã cũ).</p>
            <div className="risk-metrics-grid" aria-label="Chỉ số rủi ro quản lý">
              <div className="risk-metric-card"><span>Rủi ro cao (gần nhất)</span><strong>{managerDash.countsByRiskLevel.HIGH}</strong></div>
              <div className="risk-metric-card"><span>Rủi ro trung bình (gần nhất)</span><strong>{managerDash.countsByRiskLevel.MEDIUM}</strong></div>
              <div className="risk-metric-card"><span>Rủi ro thấp (gần nhất)</span><strong>{managerDash.countsByRiskLevel.LOW}</strong></div>
              <div className="risk-metric-card"><span>Chưa có đánh giá hiện hành</span><strong>{managerDash.riskNotCurrentTaskCount}</strong></div>
              <div className="risk-metric-card"><span>Đánh giá một phần</span><strong>{managerDash.partialCoverageTaskCount}</strong></div>
              <div className="risk-metric-card"><span>Chờ nghiệm thu</span><strong>{managerDash.awaitingReviewCount}</strong></div>
              <div className="risk-metric-card"><span>Milestone sẵn sàng</span><strong>{managerDash.milestoneReadyCount}</strong></div>
              <div className="risk-metric-card">
                <span>Yêu cầu chờ duyệt</span>
                <strong>{managerDash.pendingWithdrawalRequestCount + managerDash.pendingCapacityApprovalCount + managerDash.pendingOpenWorkRequestCount}</strong>
              </div>
            </div>

            <div className="risk-workload-box">
              <h3>Thành viên quá tải (&gt;100%)</h3>
              {managerDash.overloadedMembers.length === 0 ? (
                <p className="risk-hint">Không có thành viên quá tải trong phạm vi được xem.</p>
              ) : (
                <div className="risk-workload-list">
                  {managerDash.overloadedMembers.map((m) => (
                    <div className="risk-workload-item" key={`${m.subjectUserId}-${m.horizonAt}`}>
                      <strong>{m.displayName || "Thành viên"}</strong>
                      <span>Tải: {formatWorkloadMetric(m.workloadRatioPercent, "percent")} · {m.affectedTaskCount} công việc</span>
                      <span className="risk-hint">Mốc {new Date(m.horizonAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {!isManager && memberDash && !error && (
          <>
            <div className="risk-metrics-grid" aria-label="Chỉ số công việc của tôi">
              <div className="risk-metric-card"><span>Việc của tôi</span><strong>{memberDash.counts.myTasks}</strong></div>
              <div className="risk-metric-card"><span>Chờ tôi xác nhận</span><strong>{memberDash.counts.tasksAwaitingMyConfirmation}</strong></div>
              <div className="risk-metric-card"><span>Lời giao chờ nhận</span><strong>{memberDash.counts.pendingDirectAssignments}</strong></div>
              <div className="risk-metric-card"><span>Đơn Open Work</span><strong>{memberDash.counts.myOpenWorkRequests}</strong></div>
            </div>

            <div className="risk-workload-box">
              <h3>Định mức và tải công việc</h3>
              <p className="risk-hint">
                Định mức tuần đã duyệt: <strong>{formatWorkloadMetric(memberDash.myWorkload.capacity?.approvedWeeklyHours, "hours")}</strong>
                {" · "}Khai báo: <strong>{formatWorkloadMetric(memberDash.myWorkload.capacity?.declaredWeeklyHours, "hours")}</strong>
              </p>
              {memberDash.myWorkload.r09Horizons.length === 0 ? (
                <p className="risk-hint">Chưa có mốc tải công việc cần theo dõi.</p>
              ) : (
                <div className="risk-workload-list">
                  {memberDash.myWorkload.r09Horizons.map((h) => (
                    <div className="risk-workload-item" key={h.horizonAt}>
                      <strong>Mốc {new Date(h.horizonAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</strong>
                      <span>Tỷ lệ tải: {formatWorkloadMetric(h.workloadRatioPercent, "percent")}</span>
                      <span className="risk-hint">
                        Khả dụng: {formatWorkloadMetric(h.availableHours, "hours")} · Còn lại: {formatWorkloadMetric(h.cumulativeRemainingHours, "hours")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {(dashState === "empty" || dashState === "ready") && (
          <>
            <div className="risk-task-list">
              {dashState === "empty" ? (
                <p>Chưa có công việc trong phạm vi được xem.</p>
              ) : (
                (dashTasks ?? []).map((t) => {
                  const status = formatRiskStatus(t.risk, t.status);
                  return (
                    <Link href={`/risk?taskId=${t.id}`} key={t.id} aria-current={t.id === initialTaskId ? "page" : undefined} className="risk-task-link">
                      <strong>{t.title}</strong>
                      <span>{t.teamName}</span>
                      <span className={pillClass(status.tone)}>{status.label}</span>
                    </Link>
                  );
                })
              )}
            </div>
            <div className="risk-heading">
              <span className="risk-hint">Trang {dashPage} · {(dashTasks ?? []).length} công việc trên trang / {dashTotal} trong phạm vi được xem</span>
              <div className="risk-actions">
                <button
                  className="button button-secondary"
                  disabled={page <= 1}
                  onClick={() => {
                    setManagerDash(null);
                    setMemberDash(null);
                    setTask(null);
                    setPage((v) => v - 1);
                  }}
                >
                  Trang trước
                </button>
                <button
                  className="button button-secondary"
                  disabled={page * dashPageSize >= dashTotal}
                  onClick={() => {
                    setManagerDash(null);
                    setMemberDash(null);
                    setTask(null);
                    setPage((v) => v + 1);
                  }}
                >
                  Trang sau
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="panel" aria-labelledby="risk-alert-title">
        <div className="risk-heading">
          <h2 id="risk-alert-title">Cảnh báo của bạn</h2>
          <button className="button button-secondary" onClick={() => { setAlerts(null); setAlertError(null); setAlertReload((v) => v + 1); }}>
            Tải lại cảnh báo
          </button>
        </div>
        {alertState === "error" && <p role="alert" className="risk-error">{alertError}</p>}
        {alertState === "loading" && <p role="status">Đang tải cảnh báo…</p>}
        {(alertState === "empty" || alertState === "ready") && alerts && (
          <>
            {alertState === "empty" ? (
              <p>Không có cảnh báo trong danh sách hiện tại.</p>
            ) : (
              groupAlertsByRootCause(alerts.items).map((group) => (
                <div className="risk-alert-group" key={group.key}>
                  {group.groupKey && group.items.length > 1 && (
                    <p className="risk-hint" style={{ margin: "4px 0 6px" }}>
                      Nhóm cùng nguyên nhân gốc ({group.items.length} cảnh báo)
                    </p>
                  )}
                  {group.items.map((a) => (
                    <article className="risk-alert-item" key={a.id}>
                      <strong>
                        {a.type === "MILESTONE_CONFIRMATION"
                          ? "Mốc tiến độ cần xác nhận"
                          : a.type === "EARLY_DEPENDENCY"
                            ? "Cảnh báo công việc phụ thuộc"
                            : "Cảnh báo rủi ro"}
                      </strong>
                      <p>{a.taskTitle ?? a.milestoneName ?? "Mở đối tượng liên quan để xem chi tiết"}</p>
                      <p className="risk-hint">{a.status === "RESOLVED" ? "Đã giải quyết" : "Đang mở"} · {a.unread ? "Chưa đọc" : "Đã đọc"}</p>
                      <div className="risk-actions">
                        {a.taskId && <Link href={`/risk?taskId=${a.taskId}`} className="button button-secondary">Xem công việc</Link>}
                        {a.unread && <button className="button button-secondary" disabled={reading !== null} onClick={() => void readAlert(a.id)}>Đánh dấu đã đọc</button>}
                      </div>
                    </article>
                  ))}
                </div>
              ))
            )}
            <div className="risk-heading">
              <span className="risk-hint">Trang {alerts.page} · Tổng {alerts.total} cảnh báo</span>
              <div className="risk-actions">
                <button className="button button-secondary" disabled={alertPage <= 1} onClick={() => { setAlerts(null); setAlertPage((v) => v - 1); }}>
                  Cảnh báo trước
                </button>
                <button className="button button-secondary" disabled={alertPage * alerts.pageSize >= alerts.total} onClick={() => { setAlerts(null); setAlertPage((v) => v + 1); }}>
                  Cảnh báo sau
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {!task && !initialTaskId && <p className="risk-hint">Chọn một công việc để xem đánh giá và hội thoại riêng.</p>}
    </div>
  );
}
