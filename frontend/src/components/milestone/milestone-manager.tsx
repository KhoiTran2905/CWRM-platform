"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Info,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import type {
  Milestone,
  MilestonePage,
} from "@/lib/milestone/contract";
import {
  confirmMilestoneCompletion,
  listMilestones,
} from "@/lib/milestone/client";
import {
  toMilestoneErrorInfo,
  type MilestoneErrorInfo,
} from "@/lib/milestone/errors";
import {
  formatMilestoneConfirmation,
  formatMilestoneDeadline,
  formatMilestoneTaskCounts,
  isMilestoneConfirmable,
  isMilestoneEditable,
  milestoneStatusBadgeClass,
  milestoneStatusHint,
  milestoneStatusLabel,
} from "./milestone-format";
import { MilestoneForm } from "./milestone-form";

const PAGE_SIZE = 10;

interface Notice {
  kind: "success" | "warning" | "error" | "info";
  message: string;
}

type FormState =
  | { mode: "create"; session: number }
  | { mode: "edit"; milestone: Milestone; session: number }
  | null;

export interface MilestoneManagerProps {
  teams: Array<{ id: string; name: string }>;
  initialTeamId: string | null;
  initialPage: MilestonePage | null;
  initialPageSize?: number;
  initialError?: MilestoneErrorInfo | null;
  canManage: boolean;
}

function noticeIcon(kind: Notice["kind"]) {
  if (kind === "success") return <CheckCircle2 size={17} />;
  if (kind === "info") return <Info size={17} />;
  return <AlertCircle size={17} />;
}

function ErrorPanel({
  error,
  onRetry,
}: {
  error: MilestoneErrorInfo;
  onRetry: () => void;
}) {
  return (
    <section className="panel task-state-panel" role="alert">
      <div className="task-state-icon">
        <AlertCircle size={22} />
      </div>
      <div className="task-state-copy">
        <p className="eyebrow">Không tải được milestone</p>
        <h2>Danh sách milestone chưa sẵn sàng</h2>
        <p>{error.message}</p>
        <div className="button-row task-state-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={onRetry}
          >
            <RefreshCw size={14} />
            <span>Thử lại</span>
          </button>
          <Link className="button button-secondary" href="/tasks">
            ← Danh sách công việc
          </Link>
        </div>
      </div>
    </section>
  );
}

function LoadingPanel() {
  return (
    <div
      className="panel task-skeleton-panel"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="task-skeleton-toolbar">
        <span className="task-skeleton task-skeleton-line task-skeleton-w-30" />
        <span className="task-skeleton task-skeleton-line task-skeleton-w-20" />
      </div>
      <div className="task-skeleton-table">
        {[0, 1, 2, 3].map((row) => (
          <div className="task-skeleton-row" key={row}>
            <span className="task-skeleton task-skeleton-line task-skeleton-w-40" />
            <span className="task-skeleton task-skeleton-line task-skeleton-w-20" />
            <span className="task-skeleton task-skeleton-line task-skeleton-w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MilestoneManager({
  teams,
  initialTeamId,
  initialPage,
  initialPageSize,
  initialError = null,
  canManage,
}: MilestoneManagerProps) {
  const router = useRouter();
  const [teamId, setTeamId] = useState(
    initialTeamId ?? teams[0]?.id ?? "",
  );
  const activePageSize = initialPage?.pageSize ?? initialPageSize ?? PAGE_SIZE;
  const activeTeamRef = useRef(initialTeamId ?? teams[0]?.id ?? "");
  const requestSeqRef = useRef(0);
  const formSessionRef = useRef(0);

  const [pageData, setPageData] = useState<MilestonePage | null>(initialPage);
  const [page, setPage] = useState(initialPage?.page ?? 1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<MilestoneErrorInfo | null>(initialError);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [form, setForm] = useState<FormState>(null);
  const [confirmTarget, setConfirmTarget] = useState<Milestone | null>(null);
  const [confirmPending, setConfirmPending] = useState(false);
  const [confirmError, setConfirmError] = useState<MilestoneErrorInfo | null>(
    null,
  );

  const load = useCallback(
    async (targetTeamId: string, targetPage: number) => {
      const reqSeq = ++requestSeqRef.current;
      if (!targetTeamId) {
        if (activeTeamRef.current === targetTeamId) {
          setPageData(null);
          setError(null);
          setLoading(false);
        }
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const next = await listMilestones(targetTeamId, {
          page: targetPage,
          pageSize: activePageSize,
        });
        if (
          activeTeamRef.current !== targetTeamId ||
          requestSeqRef.current !== reqSeq
        ) {
          return;
        }
        setPageData(next);
        setPage(next.page);
      } catch (cause) {
        if (
          activeTeamRef.current !== targetTeamId ||
          requestSeqRef.current !== reqSeq
        ) {
          return;
        }
        // Lỗi API không bao giờ được hiển thị thành danh sách rỗng.
        setPageData(null);
        setError(toMilestoneErrorInfo(cause));
      } finally {
        if (
          activeTeamRef.current === targetTeamId &&
          requestSeqRef.current === reqSeq
        ) {
          setLoading(false);
        }
      }
    },
    [activePageSize],
  );

  function handleTeamChange(nextTeamId: string) {
    if (!nextTeamId || nextTeamId === teamId) return;
    activeTeamRef.current = nextTeamId;
    requestSeqRef.current += 1;
    formSessionRef.current += 1;
    setTeamId(nextTeamId);
    setPage(1);
    setPageData(null);
    setError(null);
    setNotice(null);
    setForm(null);
    setConfirmTarget(null);
    setConfirmError(null);
    void load(nextTeamId, 1);
  }

  function openForm(next: { mode: "create" } | { mode: "edit"; milestone: Milestone }) {
    setForm({ ...next, session: ++formSessionRef.current });
  }

  function closeForm(session: number) {
    if (session !== formSessionRef.current) return;
    formSessionRef.current += 1;
    setForm(null);
  }

  function goToPage(nextPage: number) {
    const totalPages = Math.max(
      1,
      Math.ceil((pageData?.total ?? 0) / (pageData?.pageSize || activePageSize)),
    );
    if (loading || nextPage < 1 || nextPage > totalPages || nextPage === page) {
      return;
    }
    setPage(nextPage);
    void load(teamId, nextPage);
  }

  async function reloadCurrent() {
    await load(activeTeamRef.current, page);
    router.refresh();
  }

  async function reloadAfterFormConflict(session: number) {
    if (session !== formSessionRef.current) return;
    closeForm(session);
    await reloadCurrent();
    setNotice({
      kind: "info",
      message:
        "Đã tải lại dữ liệu mới nhất. Vui lòng mở lại milestone nếu cần chỉnh sửa.",
    });
  }

  async function handleSaved(
    saved: Milestone,
    mode: "create" | "edit",
    session: number,
  ) {
    // A -> B -> A is still a different form session, even when the Team ID matches.
    if (session !== formSessionRef.current || saved.teamId !== activeTeamRef.current) return;
    setForm(null);
    if (mode === "create") {
      setPage(1);
      await load(saved.teamId, 1);
      if (saved.teamId !== activeTeamRef.current || session !== formSessionRef.current) return;
      setNotice({
        kind: "success",
        message: `Đã tạo milestone "${saved.name}".`,
      });
    } else {
      await load(saved.teamId, page);
      if (saved.teamId !== activeTeamRef.current || session !== formSessionRef.current) return;
      setNotice({
        kind: "success",
        message: `Đã cập nhật milestone "${saved.name}".`,
      });
    }
    router.refresh();
  }

  function startConfirm(milestone: Milestone) {
    setConfirmError(null);
    setConfirmTarget(milestone);
  }

  async function handleConfirm() {
    if (!confirmTarget || confirmPending) return;
    const targetTeamId = confirmTarget.teamId;
    const viewSession = formSessionRef.current;
    setConfirmPending(true);
    setConfirmError(null);
    try {
      const updated = await confirmMilestoneCompletion(confirmTarget.id, {
        expectedVersion: confirmTarget.version,
      });
      if (targetTeamId !== activeTeamRef.current || viewSession !== formSessionRef.current) return;
      setConfirmTarget(null);
      await load(targetTeamId, page);
      if (targetTeamId !== activeTeamRef.current || viewSession !== formSessionRef.current) return;
      setNotice({
        kind: "success",
        message: `Đã xác nhận hoàn thành milestone "${updated.name}".`,
      });
      router.refresh();
    } catch (cause) {
      if (targetTeamId !== activeTeamRef.current || viewSession !== formSessionRef.current) return;
      const info = toMilestoneErrorInfo(cause);
      if ([401, 403, 404, 409].includes(info.status)) {
        setConfirmTarget(null);
        setPageData(null);
        await load(targetTeamId, page);
        router.refresh();
      } else setConfirmError(info);
    } finally {
      setConfirmPending(false);
    }
  }

  async function reloadAfterConfirmConflict() {
    setConfirmTarget(null);
    setConfirmError(null);
    await reloadCurrent();
  }

  if (teams.length === 0) {
    return (
      <section className="panel task-state-panel" role="status">
        <div className="task-state-icon">
          <Flag size={22} />
        </div>
        <div className="task-state-copy">
          <p className="eyebrow">Chưa có team</p>
          <h2>Bạn chưa có team nào để xem milestone</h2>
          <p>
            Milestone thuộc từng team trong workspace. Hãy tham gia hoặc tạo team
            trước khi quản lý milestone.
          </p>
          <div className="button-row task-state-actions">
            <Link className="button button-secondary" href="/teams">
              Quản lý team
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const items = pageData?.items ?? [];
  const totalPages = Math.max(
    1,
    Math.ceil((pageData?.total ?? 0) / (pageData?.pageSize || PAGE_SIZE)),
  );

  return (
    <div className="milestone-manager">
      {notice ? (
        <div
          className={`task-alert task-alert-${notice.kind}`}
          role={notice.kind === "error" ? "alert" : "status"}
        >
          {noticeIcon(notice.kind)}
          <div>
            <p>{notice.message}</p>
          </div>
          <button
            type="button"
            className="task-filter-btn"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            style={{ marginLeft: "auto" }}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      {!canManage ? (
        <div className="task-alert task-alert-info" role="status">
          <Info size={17} />
          <div>
            <strong>Chế độ chỉ đọc</strong>
            <p>
              Bạn đang xem milestone của team với quyền Member. Việc tạo, chỉnh
              sửa và xác nhận hoàn thành chỉ dành cho Manager.
            </p>
          </div>
        </div>
      ) : null}

      {form ? (
        <div style={{ marginBottom: 16 }}>
          <MilestoneForm
            key={form.session}
            mode={form.mode}
            teamId={teamId}
            milestone={form.mode === "edit" ? form.milestone : undefined}
            onSaved={(saved, mode) => handleSaved(saved, mode, form.session)}
            onCancel={() => closeForm(form.session)}
            onReload={() => reloadAfterFormConflict(form.session)}
          />
        </div>
      ) : null}

      {confirmTarget ? (
        <section
          className="panel"
          role="dialog"
          aria-labelledby="milestone-confirm-title"
          style={{ marginBottom: 16 }}
        >
          <div className="section-header">
            <div>
              <p className="eyebrow">XÁC NHẬN HOÀN THÀNH</p>
              <h2 id="milestone-confirm-title">
                Xác nhận hoàn thành “{confirmTarget.name}”?
              </h2>
            </div>
          </div>
          <p className="helper-note" style={{ marginTop: 0 }}>
            Milestone đang ở trạng thái Sẵn sàng xác nhận. Sau khi xác nhận,
            milestone chuyển sang Đã hoàn thành và không thể chỉnh sửa hoặc thay
            đổi tập công việc.
          </p>

          {confirmError ? (
            <div className="task-alert task-alert-error" role="alert">
              <AlertCircle size={17} />
              <div>
                <strong>Không thể xác nhận hoàn thành</strong>
                <p>{confirmError.message}</p>
                {confirmError.code === "VERSION_CONFLICT" ||
                confirmError.status === 409 ? (
                  <div className="button-row" style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => void reloadAfterConfirmConflict()}
                    >
                      <RefreshCw size={14} />
                      <span>Tải lại dữ liệu</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="button-row">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setConfirmTarget(null);
                setConfirmError(null);
              }}
              disabled={confirmPending}
            >
              Hủy
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void handleConfirm()}
              disabled={confirmPending}
            >
              {confirmPending ? (
                <Loader2 size={15} className="task-spin" />
              ) : (
                <CheckCircle2 size={15} />
              )}
              <span>
                {confirmPending
                  ? "Đang xác nhận…"
                  : "Xác nhận hoàn thành"}
              </span>
            </button>
          </div>
        </section>
      ) : null}

      <section className="panel panel-fill">
        <div className="section-header" style={{ marginBottom: 14 }}>
          <div>
            <h2>Milestone của team</h2>
            <span className="count-label">
              {pageData
                ? `${pageData.total} milestone`
                : loading
                  ? "Đang tải…"
                  : "Chưa có dữ liệu"}
            </span>
          </div>
        </div>

        <div className="task-filter-bar">
          <div className="task-filter-group">
            <label
              className="field"
              style={{ maxWidth: 340, margin: 0 }}
            >
              Team
              <select
                className="task-filter-select"
                value={teamId}
                onChange={(event) => handleTeamChange(event.target.value)}
                aria-label="Chọn team để xem milestone"
                disabled={loading || confirmPending}
              >
                {teams.map((team) => (
                  <option value={team.id} key={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {canManage && !form ? (
            <div className="button-row">
              <button
                type="button"
                className="button button-primary"
                onClick={() => openForm({ mode: "create" })}
              >
                <Plus size={14} />
                <span>Tạo milestone</span>
              </button>
            </div>
          ) : null}
        </div>

        {loading ? (
          <LoadingPanel />
        ) : error ? (
          <ErrorPanel error={error} onRetry={() => void reloadCurrent()} />
        ) : pageData ? (
          <div className="task-crud-table-wrap">
            <table className="task-crud-table">
              <thead>
                <tr>
                  <th>Milestone</th>
                  <th>Hạn hoàn thành (GMT+7)</th>
                  <th>Trạng thái</th>
                  <th>Tiến độ công việc</th>
                  <th>Xác nhận</th>
                  {canManage ? (
                    <th style={{ textAlign: "right" }}>Thao tác</th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canManage ? 6 : 5}
                      style={{ textAlign: "center", padding: "40px 16px" }}
                    >
                      <p
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          margin: "0 0 6px",
                          color: "var(--heading)",
                        }}
                      >
                        Chưa có milestone nào trong team này
                      </p>
                      <p
                        style={{
                          fontSize: 12,
                          color: "var(--muted)",
                          margin: "0 0 16px",
                        }}
                      >
                        {canManage
                          ? "Hãy tạo milestone đầu tiên để theo dõi hạn và tiến độ công việc."
                          : "Manager của team chưa tạo milestone nào."}
                      </p>
                      {canManage ? (
                        <div
                          className="button-row"
                          style={{ justifyContent: "center" }}
                        >
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => openForm({ mode: "create" })}
                          >
                            <Plus size={14} />
                            <span>Tạo milestone</span>
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ) : (
                  items.map((milestone) => {
                    const editable =
                      canManage && isMilestoneEditable(milestone.status);
                    const completed = milestone.status === "COMPLETED";
                    const ready = isMilestoneConfirmable(milestone.status);

                    return (
                      <tr key={milestone.id}>
                        <td>
                          <div className="task-title-cell">
                            <strong style={{ fontWeight: 700, color: "var(--heading)" }}>
                              {milestone.name}
                            </strong>
                            {milestone.description ? (
                              <span
                                style={{
                                  fontSize: 11.5,
                                  color: "var(--muted)",
                                  whiteSpace: "pre-wrap",
                                  display: "-webkit-box",
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: "vertical",
                                  overflow: "hidden",
                                }}
                              >
                                {milestone.description}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <span>
                            {formatMilestoneDeadline(milestone.deadlineAt)}
                          </span>
                        </td>
                        <td>
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                            }}
                          >
                            <span
                              className={milestoneStatusBadgeClass(
                                milestone.status,
                              )}
                              title={milestoneStatusHint(milestone.status)}
                            >
                              {milestoneStatusLabel(milestone.status)}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span>
                            {formatMilestoneTaskCounts(
                              milestone.doneTaskCount,
                              milestone.totalTaskCount,
                            )}
                          </span>
                        </td>
                        <td>
                          <span
                            className="task-cell-people"
                            title={
                              milestone.confirmedByUserId
                                ? "Hệ thống đã ghi nhận người xác nhận."
                                : undefined
                            }
                          >
                            {formatMilestoneConfirmation(milestone)}
                          </span>
                        </td>
                        {canManage ? (
                          <td style={{ textAlign: "right" }}>
                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                flexWrap: "wrap",
                                justifyContent: "flex-end",
                              }}
                            >
                              {completed ? (
                                <span className="task-code-meta">
                                  Đã hoàn thành — không thể chỉnh sửa
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{
                                    minHeight: 30,
                                    padding: "0 8px",
                                    fontSize: 11,
                                  }}
                                  onClick={() =>
                                    openForm({
                                      mode: "edit",
                                      milestone,
                                    })
                                  }
                                  disabled={!editable}
                                  title={
                                    editable
                                      ? "Chỉnh sửa milestone"
                                      : "Không thể chỉnh sửa milestone"
                                  }
                                >
                                  <Pencil size={13} />
                                  <span>Sửa</span>
                                </button>
                              )}

                              {completed ? (
                                <span className="task-code-meta">
                                  Đã xác nhận hoàn thành
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="button button-primary"
                                  style={{
                                    minHeight: 30,
                                    padding: "0 8px",
                                    fontSize: 11,
                                  }}
                                  onClick={() => startConfirm(milestone)}
                                  disabled={!ready}
                                  title={
                                    ready
                                      ? "Xác nhận hoàn thành milestone"
                                      : "Chỉ xác nhận khi milestone Sẵn sàng xác nhận (mọi công việc đã hoàn thành)."
                                  }
                                >
                                  <CheckCircle2 size={13} />
                                  <span>Xác nhận hoàn thành</span>
                                </button>
                              )}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>

            {pageData.total > 0 ? (
              <div className="task-pagination">
                <div className="task-pagination-info">
                  Hiển thị{" "}
                  {Math.min((page - 1) * pageData.pageSize + 1, pageData.total)}–
                  {Math.min(page * pageData.pageSize, pageData.total)} trong
                  tổng số <strong>{pageData.total}</strong> milestone (Trang{" "}
                  {page} / {totalPages})
                </div>
                <div className="task-pagination-buttons">
                  <button
                    type="button"
                    className="task-page-btn"
                    onClick={() => goToPage(page - 1)}
                    disabled={page <= 1 || loading}
                  >
                    <ChevronLeft size={14} />
                    <span>Trước</span>
                  </button>
                  <button
                    type="button"
                    className="task-page-btn"
                    onClick={() => goToPage(page + 1)}
                    disabled={page >= totalPages || loading}
                  >
                    <span>Sau</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
