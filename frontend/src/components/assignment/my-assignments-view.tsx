"use client";

import { collectComplete, type CollectedItems } from "@/lib/assignment/pagination";
import Link from "next/link";
import { isAccessLoss } from "@/lib/assignment/access-loss";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTimeVn } from "@/components/task/task-format";
import {
  listMyAssignments,
  listMyOpenWorkRequests,
  respondToAssignment,
  toAssignmentErrorInfo,
  withdrawOpenWorkRequest,
  type Assignment,
  type AssignmentErrorInfo,
  type AssignmentPage,
  type AssignmentStatus,
  type OpenWorkRequestPage,
} from "@/lib/assignment";

export interface MyAssignmentsViewProps {
  workspaceId: string;
  initialAssignments: AssignmentPage | null;
  initialOpenWorkRequests: CollectedItems<OpenWorkRequestItem> | null;
  initialError: AssignmentErrorInfo | null;
  initialOpenWorkError: AssignmentErrorInfo | null;
}

type StatusFilter = AssignmentStatus | "ALL";
type OpenWorkRequestItem = OpenWorkRequestPage["items"][number];

const ASSIGNMENT_STATUS_LABELS: Record<Assignment["status"], string> = {
  PENDING_ACCEPTANCE: "Chờ phản hồi",
  ACCEPTED: "Đã nhận việc",
  DECLINED: "Đã từ chối",
};

const SOURCE_LABELS: Record<Assignment["source"], string> = {
  DIRECT: "Giao trực tiếp",
  OPEN_WORK: "Nhận việc tự do",
  REPLACEMENT: "Thay thế nhân sự",
};

const ENDED_REASON_LABELS: Record<NonNullable<Assignment["endedReason"]>, string> = {
  DECLINED: "Người nhận từ chối",
  CANCELLED_BY_MANAGER: "Quản lý đã hủy lời mời",
  WITHDRAWN: "Đã rút",
  REPLACED: "Đã được thay thế",
  ENDED_BY_MANAGER: "Quản lý đã kết thúc",
};

const OPEN_WORK_STATUS_LABELS: Record<OpenWorkRequestItem["status"], string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Bị từ chối",
  WITHDRAWN: "Đã rút",
};

const PAGE_SIZE = 10;

function AssignmentErrorPanel({
  error,
  onReload,
  disabled,
}: {
  error: AssignmentErrorInfo;
  onReload: () => void;
  disabled: boolean;
}) {
  const canReload =
    error.status === 409 ||
    error.code === "VERSION_CONFLICT" ||
    error.code === "INVALID_STATE_TRANSITION";

  return (
    <div className="task-alert task-alert-error" role="alert">
      <div>
        <strong>{error.message}</strong>
        {error.code === "VERSION_CONFLICT" && (
          <p>Dữ liệu vừa thay đổi ở nơi khác. Hãy tải lại để xem trạng thái mới nhất.</p>
        )}
        {error.code === "INVALID_STATE_TRANSITION" && (
          <p>Trạng thái hiện tại không còn cho phép thao tác này.</p>
        )}
        {canReload && (
          <button
            type="button"
            className="button button-secondary"
            style={{ marginTop: 8 }}
            onClick={onReload}
            disabled={disabled}
          >
            Tải lại dữ liệu
          </button>
        )}
      </div>
    </div>
  );
}

export function MyAssignmentsView({
  workspaceId,
  initialAssignments,
  initialOpenWorkRequests,
  initialError,
  initialOpenWorkError,
}: MyAssignmentsViewProps) {
  const router = useRouter();
  const [assignments, setAssignments] = useState<AssignmentPage | null>(initialAssignments);
  const [openWorkRequests, setOpenWorkRequests] = useState<CollectedItems<OpenWorkRequestItem> | null>(
    initialOpenWorkRequests,
  );
  const [assignmentError, setAssignmentError] = useState<AssignmentErrorInfo | null>(
    initialError,
  );
  const [openWorkError, setOpenWorkError] = useState<AssignmentErrorInfo | null>(
    initialOpenWorkError,
  );
  const [actionError, setActionError] = useState<AssignmentErrorInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initialAssignments && !initialError);
  const [openWorkLoading, setOpenWorkLoading] = useState(
    !initialOpenWorkRequests && !initialOpenWorkError,
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [page, setPage] = useState(initialAssignments?.page ?? 1);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [declineReasons, setDeclineReasons] = useState<Record<string, string>>({});

  const assignmentSequence = useRef(0);
  const openWorkSequence = useRef(0);
  const busyRef = useRef(false);

  const loadAssignments = useCallback(
    async (targetPage: number, filter: StatusFilter) => {
      const sequence = assignmentSequence.current + 1;
      assignmentSequence.current = sequence;
      try {
        const data = await listMyAssignments({
          workspaceId,
          page: targetPage,
          pageSize: PAGE_SIZE,
          ...(filter === "ALL" ? {} : {
            status: filter,
            ...(filter === "PENDING_ACCEPTANCE" || filter === "ACCEPTED" ? { active: true } : {}),
          }),
        });
        if (sequence !== assignmentSequence.current) return;
        setAssignments(data);
        setPage(data.page);
        setAssignmentError(null);
      } catch (error) {
        if (sequence !== assignmentSequence.current) return;
        const info = toAssignmentErrorInfo(error); setAssignmentError(info);
        if (isAccessLoss(info)) setAssignments(null);
      } finally {
        if (sequence === assignmentSequence.current) setLoading(false);
      }
    },
    [workspaceId],
  );

  const loadOpenWorkRequests = useCallback(async () => {
    const sequence = openWorkSequence.current + 1;
    openWorkSequence.current = sequence;
    try {
      const data = await collectComplete<OpenWorkRequestItem>((page, pageSize) => listMyOpenWorkRequests({ workspaceId, page, pageSize }));
      if (sequence !== openWorkSequence.current) return;
      setOpenWorkRequests(data);
      setOpenWorkError(null);
    } catch (error) {
      if (sequence !== openWorkSequence.current) return;
      const info = toAssignmentErrorInfo(error); setOpenWorkError(info);
      if (isAccessLoss(info)) setOpenWorkRequests(null);
    } finally {
      if (sequence === openWorkSequence.current) setOpenWorkLoading(false);
    }
  }, [workspaceId]);

  const reloadAssignments = useCallback(() => {
    setLoading(true);
    void loadAssignments(page, statusFilter);
  }, [loadAssignments, page, statusFilter]);

  const reloadOpenWorkRequests = useCallback(() => {
    setOpenWorkLoading(true);
    void loadOpenWorkRequests();
  }, [loadOpenWorkRequests]);

  useEffect(() => {
    if (initialAssignments || initialError) return;
    let active = true;
    const sequence = assignmentSequence.current + 1;
    assignmentSequence.current = sequence;
    listMyAssignments({ workspaceId, page: 1, pageSize: PAGE_SIZE })
      .then((data) => {
        if (!active || sequence !== assignmentSequence.current) return;
        setAssignments(data);
        setPage(data.page);
        setAssignmentError(null);
      })
      .catch((error) => {
        if (!active || sequence !== assignmentSequence.current) return;
        const info = toAssignmentErrorInfo(error); setAssignmentError(info);
        if (isAccessLoss(info)) setAssignments(null);
      })
      .finally(() => {
        if (active && sequence === assignmentSequence.current) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialAssignments, initialError, workspaceId]);

  useEffect(() => {
    if (initialOpenWorkRequests || initialOpenWorkError) return;
    let active = true;
    const sequence = openWorkSequence.current + 1;
    openWorkSequence.current = sequence;
    collectComplete<OpenWorkRequestItem>((page, pageSize) => listMyOpenWorkRequests({ workspaceId, page, pageSize }))
      .then((data) => {
        if (!active || sequence !== openWorkSequence.current) return;
        setOpenWorkRequests(data);
        setOpenWorkError(null);
      })
      .catch((error) => {
        if (!active || sequence !== openWorkSequence.current) return;
        const info = toAssignmentErrorInfo(error); setOpenWorkError(info);
      if (isAccessLoss(info)) setOpenWorkRequests(null);
      })
      .finally(() => {
        if (active && sequence === openWorkSequence.current) setOpenWorkLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialOpenWorkError, initialOpenWorkRequests, workspaceId]);

  const refreshAfterMutation = useCallback(async () => {
    await Promise.all([
      loadAssignments(page, statusFilter),
      loadOpenWorkRequests(),
    ]);
    router.refresh();
  }, [loadAssignments, loadOpenWorkRequests, page, router, statusFilter]);

  const reloadAll = useCallback(() => {
    setLoading(true);
    setOpenWorkLoading(true);
    void refreshAfterMutation();
  }, [refreshAfterMutation]);

  const runAction = useCallback(
    async (key: string, action: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyKey(key);
      setActionError(null);
      setNotice(null);
      try {
        await action();
      } catch (error) {
        const info = toAssignmentErrorInfo(error); setActionError(info);
        if (isAccessLoss(info)) { assignmentSequence.current += 1; openWorkSequence.current += 1; setAssignments(null); setOpenWorkRequests(null); setDecliningId(null); setDeclineReasons({}); setLoading(false); setOpenWorkLoading(false); router.refresh(); }
      } finally {
        busyRef.current = false;
        setBusyKey(null);
      }
    },
    [router],
  );

  function changeFilter(next: StatusFilter) {
    setStatusFilter(next);
    setPage(1);
    setActionError(null);
    setNotice(null);
    setLoading(true);
    void loadAssignments(1, next);
  }

  function goToPage(next: number) {
    if (next < 1) return;
    setLoading(true);
    void loadAssignments(next, statusFilter);
  }

  function acceptAssignment(assignment: Assignment) {
    void runAction(`respond:${assignment.id}`, async () => {
      await respondToAssignment(assignment.id, {
        response: "ACCEPTED",
        expectedVersion: assignment.version,
      });
      setNotice(
        "Đã chấp nhận công việc. Bạn là người thực hiện (R); công việc không tự động bắt đầu.",
      );
      await refreshAfterMutation();
    });
  }

  function declineAssignment(assignment: Assignment) {
    const reason = (declineReasons[assignment.id] ?? "").trim();
    void runAction(`respond:${assignment.id}`, async () => {
      await respondToAssignment(assignment.id, {
        response: "DECLINED",
        ...(reason ? { reason } : {}),
        expectedVersion: assignment.version,
      });
      setNotice("Đã từ chối công việc.");
      setDecliningId(null);
      setDeclineReasons((current) => {
        const next = { ...current };
        delete next[assignment.id];
        return next;
      });
      await refreshAfterMutation();
    });
  }

  function withdrawRequest(request: OpenWorkRequestItem) {
    void runAction(`withdraw:${request.id}`, async () => {
      await withdrawOpenWorkRequest(request.id);
      setNotice("Đã rút yêu cầu nhận việc tự do.");
      await refreshAfterMutation();
    });
  }

  const items = assignments?.items ?? [];
  const totalPages = assignments
    ? Math.max(1, Math.ceil(assignments.total / assignments.pageSize))
    : 1;
  const openWorkItems = openWorkRequests?.items ?? [];

  if ([assignmentError, openWorkError, actionError].some(isAccessLoss)) return <section className="panel" role="alert"><p>Bạn không còn quyền xem dữ liệu này.</p><button className="button button-secondary" onClick={() => window.location.reload()}>Tải lại quyền truy cập</button></section>;
  return (
    <div className="assignment-my-work">
      <style>{`
        .assignment-my-work { display: flex; flex-direction: column; gap: 14px; }
        .assignment-my-work-grid { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(300px, 0.9fr); gap: 14px; align-items: start; }
        .assignment-my-work .panel { margin-bottom: 0; }
        .assignment-my-work-toolbar { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
        .assignment-my-work-toolbar .field { min-width: 180px; }
        .assignment-my-work-list { display: flex; flex-direction: column; gap: 9px; }
        .assignment-my-work-card { padding: 11px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-soft); }
        .assignment-my-work-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
        .assignment-my-work-meta { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
        .assignment-my-work-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 9px; }
        .assignment-my-work-inline { display: grid; gap: 8px; margin-top: 9px; padding-top: 9px; border-top: 1px dashed var(--border); }
        .assignment-my-work-inline textarea { min-height: 60px; resize: vertical; }
        .assignment-my-work-note { margin: 8px 0 0; padding: 8px 10px; border-radius: 7px; background: rgba(14, 165, 233, 0.08); border: 1px solid rgba(14, 165, 233, 0.22); font-size: 12px; color: var(--text); }
        .assignment-my-work-pager { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border); }
        .assignment-my-work-empty { margin: 0; font-size: 12.5px; color: var(--muted); }
        .assignment-my-work-count { font-size: 12px; color: var(--muted); }
        @media (max-width: 1024px) { .assignment-my-work-grid { grid-template-columns: 1fr; } }
        @media (max-width: 640px) {
          .assignment-my-work-actions .button { flex: 1 1 auto; justify-content: center; }
          .assignment-my-work-toolbar .field { width: 100%; }
        }
      `}</style>

      {actionError && (
        <AssignmentErrorPanel
          error={actionError}
          onReload={reloadAll}
          disabled={busyKey !== null}
        />
      )}

      {notice && (
        <div className="task-alert task-alert-success" role="status">
          <div>
            <strong>{notice}</strong>
          </div>
        </div>
      )}

      <div className="assignment-my-work-grid">
        <section className="panel" aria-labelledby="my-assignments-heading">
          <div className="section-header">
            <div>
              <p className="eyebrow">PHÂN CÔNG CỦA TÔI</p>
              <h2 id="my-assignments-heading">Công việc được giao cho tôi</h2>
            </div>
            <span className="assignment-my-work-count">
              {assignments ? `${assignments.total} phân công` : "Đang tải"}
            </span>
          </div>

          {items.some((item) => item.status === "PENDING_ACCEPTANCE" && !item.endedAt) ? (
            <p className="assignment-my-work-meta">Nhận lời giao việc chưa bắt đầu công việc.</p>
          ) : null}
          <div className="assignment-my-work-toolbar">
            <label className="field">
              Trạng thái
              <select
                value={statusFilter}
                onChange={(event) => changeFilter(event.target.value as StatusFilter)}
                disabled={loading || busyKey !== null}
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="PENDING_ACCEPTANCE">Chờ phản hồi</option>
                <option value="ACCEPTED">Đã nhận việc</option>
                <option value="DECLINED">Đã từ chối</option>
              </select>
            </label>
            <span className="assignment-my-work-count">
              Trang {assignments?.page ?? page}/{totalPages}
            </span>
          </div>

          {assignmentError && (
            <AssignmentErrorPanel
              error={assignmentError}
              onReload={reloadAssignments}
              disabled={busyKey !== null}
            />
          )}

          {loading && items.length === 0 ? (
            <p className="assignment-my-work-empty">Đang tải phân công...</p>
          ) : items.length === 0 ? (
            <p className="assignment-my-work-empty">
              Không có phân công nào phù hợp với bộ lọc hiện tại.
            </p>
          ) : (
            <div className="assignment-my-work-list">
              {items.map((assignment) => {
                const isPending = assignment.status === "PENDING_ACCEPTANCE" && !assignment.endedAt;
                const isEnded = Boolean(assignment.endedAt) || assignment.status === "DECLINED";
                const displayStatus = assignment.endedAt
                  ? assignment.endedReason === "CANCELLED_BY_MANAGER" ? "Đã hủy lời mời"
                    : assignment.endedReason === "DECLINED" ? "Đã từ chối"
                    : assignment.endedReason === "WITHDRAWN" ? "Đã rút"
                    : assignment.endedReason === "REPLACED" ? "Đã thay thế" : "Đã kết thúc"
                  : ASSIGNMENT_STATUS_LABELS[assignment.status];
                const isDeclining = decliningId === assignment.id;
                return (
                  <article className="assignment-my-work-card" key={assignment.id}>
                    <div className="assignment-my-work-head">
                      <div>
                        <div className="badge-row">
                          <StatusBadge value={assignment.endedAt ? "ENDED" : assignment.status} kind="assignmentStatus" label={displayStatus} />
                          <StatusBadge
                            value={assignment.source}
                            label={SOURCE_LABELS[assignment.source]}
                          />
                          {assignment.taskRoleName && (
                            <StatusBadge value="taskRole" label={assignment.taskRoleName} />
                          )}
                        </div>
                        <h3 style={{ margin: "6px 0 0", fontSize: 13.5 }}>
                          {assignment.taskTitle}
                        </h3>
                        <p className="assignment-my-work-meta">
                          {displayStatus}
                          {assignment.respondedAt
                            ? ` · phản hồi ${formatDateTimeVn(assignment.respondedAt)}`
                            : ""}
                          {assignment.effortEstimateHours !== null &&
                          assignment.effortEstimateHours !== undefined
                            ? ` · ước lượng ${assignment.effortEstimateHours} giờ`
                            : ""}
                        </p>
                        {assignment.responseReason && (
                          <p className="assignment-my-work-meta">
                            Lý do phản hồi: {assignment.responseReason}
                          </p>
                        )}
                        {assignment.endedAt && (
                          <p className="assignment-my-work-meta">
                            Kết thúc {formatDateTimeVn(assignment.endedAt)}
                            {assignment.endedReason
                              ? ` · ${ENDED_REASON_LABELS[assignment.endedReason]}`
                              : ""}
                          </p>
                        )}
                      </div>
                      <Link className="text-link" href={`/tasks/${assignment.taskId}`}>
                        Xem công việc
                      </Link>
                    </div>

                    {isPending && (
                      <>
                        <div className="assignment-my-work-actions">
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => acceptAssignment(assignment)}
                            disabled={busyKey !== null}
                          >
                            {busyKey === `respond:${assignment.id}` ? "Đang xử lý..." : "Chấp nhận"}
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => {
                              setActionError(null);
                              setNotice(null);
                              setDecliningId(isDeclining ? null : assignment.id);
                            }}
                            disabled={busyKey !== null}
                          >
                            Từ chối
                          </button>
                        </div>
                      </>
                    )}

                    {isPending && isDeclining && (
                      <div className="assignment-my-work-inline">
                        <label className="field">
                          Lý do từ chối (không bắt buộc)
                          <textarea
                            value={declineReasons[assignment.id] ?? ""}
                            onChange={(event) =>
                              setDeclineReasons((current) => ({
                                ...current,
                                [assignment.id]: event.target.value,
                              }))
                            }
                            placeholder="Bạn có thể để trống hoặc mô tả ngắn lý do"
                            disabled={busyKey !== null}
                          />
                        </label>
                        <div className="assignment-my-work-actions">
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => declineAssignment(assignment)}
                            disabled={busyKey !== null}
                          >
                            {busyKey === `respond:${assignment.id}`
                              ? "Đang xử lý..."
                              : "Xác nhận từ chối"}
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => setDecliningId(null)}
                            disabled={busyKey !== null}
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )}

                    {isEnded && (
                      <p className="assignment-my-work-meta">
                        Phân công này đã kết thúc và không còn chiếm vị trí thực hiện.
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          <div className="assignment-my-work-pager">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => goToPage(page - 1)}
              disabled={loading || busyKey !== null || page <= 1}
            >
              Trang trước
            </button>
            <span className="assignment-my-work-count">
              Trang {assignments?.page ?? page}/{totalPages}
            </span>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => goToPage(page + 1)}
              disabled={loading || busyKey !== null || page >= totalPages}
            >
              Trang sau
            </button>
          </div>
        </section>

        <section className="panel" aria-labelledby="my-open-work-heading">
          <div className="section-header">
            <div>
              <p className="eyebrow">NHẬN VIỆC TỰ DO</p>
              <h2 id="my-open-work-heading">Yêu cầu nhận việc tự do của tôi</h2>
            </div>
            <span className="assignment-my-work-count">
              {openWorkRequests ? `${openWorkRequests.total} yêu cầu` : "Đang tải"}
            </span>
          </div>

          {openWorkError && (
            <AssignmentErrorPanel
              error={openWorkError}
              onReload={reloadOpenWorkRequests}
              disabled={busyKey !== null}
            />
          )}

          {openWorkLoading && openWorkItems.length === 0 ? (
            <p className="assignment-my-work-empty">Đang tải yêu cầu nhận việc tự do...</p>
          ) : openWorkItems.length === 0 ? (
            <p className="assignment-my-work-empty">
              Bạn chưa gửi yêu cầu nhận việc tự do nào.
            </p>
          ) : (
            <div className="assignment-my-work-list">
              {openWorkItems.map((request) => (
                <article className="assignment-my-work-card" key={request.id}>
                  <div className="assignment-my-work-head">
                    <div>
                      <div className="badge-row">
                        <StatusBadge value={request.status} kind="requestStatus" />
                      </div>
                      <h3 style={{ margin: "6px 0 0", fontSize: 13.5 }}>
                        {request.taskTitle}
                      </h3>
                      <p className="assignment-my-work-meta">
                        {OPEN_WORK_STATUS_LABELS[request.status]} · gửi{" "}
                        {formatDateTimeVn(request.createdAt)}
                      </p>
                      {request.reason && (
                        <p className="assignment-my-work-meta">Lý do gửi: {request.reason}</p>
                      )}
                      {request.decisionReason && (
                        <p className="assignment-my-work-meta">
                          Phản hồi từ quản lý: {request.decisionReason}
                        </p>
                      )}
                      {request.withdrawnAt && (
                        <p className="assignment-my-work-meta">
                          Đã rút {formatDateTimeVn(request.withdrawnAt)}
                        </p>
                      )}
                    </div>
                    <Link className="text-link" href={`/tasks/${request.taskId}`}>
                      Xem công việc
                    </Link>
                  </div>

                  {request.status === "PENDING" && (
                    <div className="assignment-my-work-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => withdrawRequest(request)}
                        disabled={busyKey !== null}
                      >
                        {busyKey === `withdraw:${request.id}`
                          ? "Đang rút..."
                          : "Rút yêu cầu"}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {openWorkRequests &&
            openWorkRequests.total > openWorkItems.length && (
              <p className="assignment-my-work-count" style={{ marginTop: 10 }}>
                Đang hiển thị {openWorkItems.length}/{openWorkRequests.total} yêu cầu gần nhất.
              </p>
            )}
        </section>
      </div>
    </div>
  );
}

export default MyAssignmentsView;
