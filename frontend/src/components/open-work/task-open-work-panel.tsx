"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { isAccessLoss } from "@/lib/assignment/access-loss";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RotateCw,
  Send,
  Undo2,
  Unlock,
  Users,
  XCircle,
} from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTimeVn } from "@/components/task/task-format";
import type { Task, TaskOpenWork } from "@/lib/task/contract";
import type {
  OpenWorkClosedReason,
  OpenWorkEligibility,
  OpenWorkRequest,
  OpenWorkState,
  RequestStatus,
} from "@/lib/assignment/contract";
import {
  approveOpenWorkRequest,
  closeOpenWorkRegistration,
  createOpenWorkRequest,
  openWorkRegistration,
  rejectOpenWorkRequest,
  withdrawOpenWorkRequest,
} from "@/lib/assignment/client";
import {
  toAssignmentErrorInfo,
  type AssignmentErrorInfo,
} from "@/lib/assignment/errors";

type FeedbackKind = "success" | "error" | "warning" | "info" | "conflict";

interface Feedback {
  kind: FeedbackKind;
  message: string;
}

interface RoleOption {
  id: string;
  name: string;
}

interface TeamMemberOption {
  userId: string;
  displayName: string;
}

export interface TaskOpenWorkPanelProps {
  task: Task;
  isManager: boolean;
  dataReady?: boolean;
  showSlotSummary?: boolean;
  roles?: RoleOption[];
  teamMembers?: TeamMemberOption[];
  eligibility?: OpenWorkEligibility | null;
  requests?: OpenWorkRequest[];
}

const BLOCKED_REASON_LABELS: Record<string, string> = {
  ALREADY_RESPONSIBLE: "Bạn đã là người thực hiện của công việc này.",
  DUPLICATE_PENDING: "Bạn đã có một yêu cầu đang chờ duyệt trên công việc này.",
  TEMPORARILY_FULL: "Tạm thời hết chỗ do có lời mời đang chờ phản hồi.",
  CLOSED: "Đăng ký nhận việc đã đóng.",
  NOT_OPENED: "Đăng ký nhận việc chưa được mở.",
  TASK_STATUS_NOT_ALLOWED:
    "Công việc không ở trạng thái cho phép gửi yêu cầu nhận việc.",
};

function stateLabel(
  state: OpenWorkState,
  closedReason: OpenWorkClosedReason | null,
): string {
  switch (state) {
    case "OPEN":
      return "Đang mở đăng ký";
    case "TEMPORARILY_FULL":
      return "Tạm đầy chỗ";
    case "CLOSED":
      return closedReason === "FILLED"
        ? "Đã đóng — đủ người"
        : closedReason === "MANAGER_CLOSED"
          ? "Đã đóng bởi trưởng nhóm"
          : "Đã đóng";
    case "NOT_OPENED":
    default:
      return "Chưa mở đăng ký";
  }
}

function stateBadgeClass(
  state: OpenWorkState,
  closedReason: OpenWorkClosedReason | null,
): string {
  if (state === "OPEN") return "task-badge task-badge-inprogress";
  if (state === "TEMPORARILY_FULL") return "task-badge task-badge-review";
  if (state === "CLOSED") {
    return closedReason === "FILLED"
      ? "task-badge task-badge-done"
      : "task-badge task-badge-blocked";
  }
  return "task-badge task-badge-todo";
}

function feedbackFor(
  info: AssignmentErrorInfo,
  context: "apply" | "withdraw" | "open" | "close" | "approve" | "reject",
): Feedback {
  if (info.code === "VERSION_CONFLICT") {
    return {
      kind: "conflict",
      message:
        "Công việc vừa được người khác cập nhật. Vui lòng tải lại trang để lấy dữ liệu mới nhất.",
    };
  }
  if (info.code === "OPEN_WORK_TEMPORARILY_FULL") {
    return {
      kind: "warning",
      message:
        "Hết suất tạm thời do có lời mời đang chờ xác nhận. Vui lòng thử lại sau khi có người phản hồi.",
    };
  }
  if (info.code === "UNIQUE_CONFLICT") {
    return {
      kind: "warning",
      message:
        "Không thể gửi: bạn đã là người thực hiện hoặc đang có yêu cầu chờ duyệt trên công việc này.",
    };
  }
  if (info.code === "OPEN_WORK_CLOSED") {
    return {
      kind: "error",
      message: "Đăng ký nhận việc đã đóng nên không thể thực hiện thao tác này.",
    };
  }
  if (info.code === "INVALID_STATE_TRANSITION") {
    return {
      kind: "error",
      message:
        context === "withdraw"
          ? "Yêu cầu không còn ở trạng thái chờ duyệt (có thể đã được duyệt hoặc bị từ chối)."
          : "Thao tác không hợp lệ ở trạng thái hiện tại của công việc.",
    };
  }
  if (info.code === "CAPACITY_EXCEEDED") {
    return {
      kind: "warning",
      message:
        "Số chỗ đang giữ đã đạt giới hạn của công việc. Vui lòng tải lại để xem tình trạng mới nhất.",
    };
  }
  return { kind: "error", message: info.message };
}

function SlotMeter({
  occupied,
  required,
}: {
  occupied: number;
  required: number;
}) {
  const safeRequired = Math.max(1, required);
  const safeOccupied = Math.max(0, Math.min(occupied, safeRequired));
  const visible = Math.min(safeRequired, 16);
  const filled = Math.min(safeOccupied, visible);

  return (
    <div className="open-work-slots">
      <span
        className="open-work-slot-bars"
        role="img"
        aria-label={`${safeOccupied}/${safeRequired} chỗ đã giữ`}
      >
        {Array.from({ length: visible }, (_, index) => (
          <span
            key={index}
            className={
              index < filled
                ? "open-work-slot open-work-slot-filled"
                : "open-work-slot"
            }
          />
        ))}
      </span>
      <span className="open-work-slot-label">
        Đã giữ {safeOccupied}/{safeRequired} chỗ
        {safeRequired > 16 ? " (hiển thị rút gọn)" : ""}
      </span>
    </div>
  );
}

function requestStatusHint(status: RequestStatus | null): string | null {
  switch (status) {
    case "PENDING":
      return "Yêu cầu của bạn đang chờ trưởng nhóm duyệt.";
    case "APPROVED":
      return "Yêu cầu của bạn đã được duyệt.";
    case "REJECTED":
      return "Yêu cầu của bạn đã bị từ chối.";
    case "WITHDRAWN":
      return "Bạn đã rút yêu cầu này.";
    default:
      return null;
  }
}

export function TaskOpenWorkPanel({
  task,
  isManager,
  roles = [],
  teamMembers = [],
  eligibility = null,
  requests = [],
  dataReady = true,
  showSlotSummary = true,
}: TaskOpenWorkPanelProps) {
  const router = useRouter();
  const [accessLost, setAccessLost] = useState(false);
  const busyRef = useRef(false);
  const [refreshPending, startRefresh] = useTransition();
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [approveRole, setApproveRole] = useState<Record<string, string>>({});

  const openWork: TaskOpenWork | null = task.openWork ?? null;
  const actions = task.availableActions ?? [];
  const canOpen = dataReady && actions.includes("OPEN_OPEN_WORK");
  const canClose = dataReady && actions.includes("CLOSE_OPEN_WORK");
  const canRequest = dataReady && eligibility?.canApply === true && actions.includes("REQUEST_OPEN_WORK");
  const canWithdraw = dataReady && actions.includes("WITHDRAW_OPEN_WORK_REQUEST");
  const canApprove = dataReady && actions.includes("APPROVE_OPEN_WORK_REQUEST");
  const canReject = dataReady && actions.includes("REJECT_OPEN_WORK_REQUEST");

  const roleNames = useMemo(
    () => new Map(roles.map((role) => [role.id, role.name])),
    [roles],
  );
  const memberNames = useMemo(
    () => new Map(teamMembers.map((member) => [member.userId, member.displayName])),
    [teamMembers],
  );

  const pendingRequests = useMemo(
    () => requests.filter((request) => request.status === "PENDING"),
    [requests],
  );
  const myPendingRequest = useMemo(() => {
    if (task.myRequestStatus !== "PENDING") return null;
    return requests.find((request) => request.status === "PENDING") ?? null;
  }, [requests, task.myRequestStatus]);

  async function run(
    key: string,
    successMessage: string,
    context: "apply" | "withdraw" | "open" | "close" | "approve" | "reject",
    action: () => Promise<unknown>,
  ) {
    if (busyRef.current || refreshPending || !dataReady) return;
    busyRef.current = true;
    setPendingAction(key);
    setFeedback(null);
    try {
      await action();
      setFeedback({ kind: "success", message: successMessage });
      setEndingId(null);
      setRejectReason("");
      startRefresh(() => router.refresh());
    } catch (error) {
      const info = toAssignmentErrorInfo(error); setFeedback(feedbackFor(info, context));
      if (isAccessLoss(info)) { setAccessLost(true); setEndingId(null); setRejectReason(""); setApproveRole({}); startRefresh(() => router.refresh()); }
    } finally {
      busyRef.current = false;
      setPendingAction(null);
    }
  }

  function handleOpen() {
    void run("open", "Đã mở đăng ký nhận việc tự do.", "open", () =>
      openWorkRegistration(task.id, { expectedVersion: task.version }),
    );
  }

  function handleClose() {
    void run("close", "Đã đóng đăng ký nhận việc tự do.", "close", () =>
      closeOpenWorkRegistration(task.id, { expectedVersion: task.version }),
    );
  }

  function handleApply() {
    void run(
      "apply",
      "Đã gửi yêu cầu nhận việc. Trưởng nhóm sẽ duyệt khi còn chỗ.",
      "apply",
      () =>
        createOpenWorkRequest(task.id, { expectedVersion: task.version }),
    );
  }

  function handleWithdraw() {
    if (!myPendingRequest) {
      setFeedback({
        kind: "warning",
        message:
          "Không tìm thấy yêu cầu đang chờ để rút. Vui lòng tải lại trang để cập nhật trạng thái mới nhất.",
      });
      return;
    }
    void run("withdraw", "Đã rút yêu cầu nhận việc.", "withdraw", () =>
      withdrawOpenWorkRequest(myPendingRequest.id),
    );
  }

  function handleApprove(request: OpenWorkRequest) {
    const taskRoleId = approveRole[request.id] || undefined;
    void run(
      `approve:${request.id}`,
      "Đã duyệt yêu cầu nhận việc.",
      "approve",
      () =>
        approveOpenWorkRequest(request.id, {
          expectedVersion: task.version,
          ...(taskRoleId ? { taskRoleId } : {}),
        }),
    );
  }

  function handleReject(request: OpenWorkRequest) {
    const reason = rejectReason.trim();
    if (!reason) {
      setFeedback({
        kind: "error",
        message: "Vui lòng nhập lý do từ chối yêu cầu nhận việc.",
      });
      return;
    }
    void run(
      `reject:${request.id}`,
      "Đã từ chối yêu cầu nhận việc.",
      "reject",
      () => rejectOpenWorkRequest(request.id, { reason }),
    );
  }

  if (!openWork) {
    return (
      <section className="panel open-work-panel" aria-labelledby="open-work-heading">
        <div className="section-header">
          <div>
            <p className="eyebrow">NHẬN VIỆC TỰ DO</p>
            <h2 id="open-work-heading">Đăng ký nhận việc tự do</h2>
          </div>
        </div>
        <p className="helper-note" style={{ margin: 0 }}>
          Công việc này không có dữ liệu đăng ký nhận việc tự do.
        </p>
      </section>
    );
  }

  const state = openWork.state;
  const closedReason = openWork.closedReason;
  const myHint = requestStatusHint(task.myRequestStatus);
  const stateHint =
    state === "CLOSED"
      ? closedReason === "FILLED"
        ? "Đăng ký đã đóng vì đã đủ số người thực hiện."
        : "Đăng ký đã được trưởng nhóm đóng."
      : state === "TEMPORARILY_FULL"
        ? "Đăng ký vẫn mở nhưng các vị trí đang được giữ cho lời mời chờ phản hồi."
        : null;

  const missingRoleNames = (eligibility?.missingRoleIds ?? [])
    .map((id) => roleNames.get(id))
    .filter((name): name is string => Boolean(name));
  const matchedRoleCount = eligibility?.matchedRoleIds.length ?? 0;
  const missingSkillCount = eligibility?.missingSkillIds.length ?? 0;
  const blockedLabel = eligibility?.blockedReason
    ? BLOCKED_REASON_LABELS[eligibility.blockedReason] ?? null
    : null;

  if (accessLost) return <section className="panel" role="alert"><p>Bạn không còn quyền xem dữ liệu này.</p><button className="button button-secondary" onClick={() => window.location.reload()}>Tải lại quyền truy cập</button></section>;
  return (
    <section className="panel open-work-panel" aria-labelledby="open-work-heading">
      <style>{`
        .open-work-panel .section-header { flex-wrap: wrap; gap: 10px; }
        .open-work-panel { display: flex; flex-direction: column; gap: 14px; }
        .open-work-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
        .open-work-stat { padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-soft); }
        .open-work-stat span { display: block; font-size: 12px; color: var(--muted); font-weight: 650; }
        .open-work-stat strong { display: block; margin-top: 2px; font-size: 16px; color: var(--heading); }
        .open-work-stat small { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); }
        .open-work-slots { display: flex; flex-direction: column; gap: 6px; }
        .open-work-slot-bars { display: inline-flex; align-items: center; gap: 3px; flex-wrap: wrap; }
        .open-work-slot { width: 16px; height: 6px; border-radius: 3px; border: 1px dashed var(--border-strong); background: transparent; }
        .open-work-slot-filled { border: 1px solid var(--success-text); background: var(--success-text); }
        .open-work-slot-label { font-size: 12px; color: var(--muted); font-weight: 600; }
        .open-work-eligibility { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border-radius: 8px; background: var(--card-soft); border: 1px solid var(--border); font-size: 12px; color: var(--text); }
        .open-work-eligibility strong { color: var(--heading); font-size: 12.5px; }
        .open-work-eligibility small { color: var(--muted); font-size: 12px; line-height: 1.5; }
        .open-work-actions { display: flex; gap: 8px; flex-wrap: wrap; }
        .open-work-requests { display: flex; flex-direction: column; gap: 8px; }
        .open-work-request { padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-soft); }
        .open-work-request-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
        .open-work-request-meta { margin: 3px 0 0; font-size: 12px; color: var(--muted); }
        .open-work-inline { display: grid; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--border); }
        .open-work-inline textarea { min-height: 64px; resize: vertical; }
        .open-work-empty { margin: 0; font-size: 12.5px; color: var(--muted); }
        @media (max-width: 640px) {
          .open-work-actions .button { flex: 1 1 auto; justify-content: center; }
        }
      `}</style>

      <div className="section-header">
        <div>
          <p className="eyebrow">NHẬN VIỆC TỰ DO</p>
          <h2 id="open-work-heading">Đăng ký nhận việc tự do</h2>
        </div>
        <span className={stateBadgeClass(state, closedReason)}>
          {stateLabel(state, closedReason)}
        </span>
      </div>

      {showSlotSummary || task.myRequestStatus ? <div className="open-work-summary">
        {showSlotSummary ? <>
        <div className="open-work-stat">
          <span>Vị trí đã sử dụng/giữ chỗ</span>
          <strong>
            {openWork.occupiedSlots}/{openWork.requiredPeople}
          </strong>
          <SlotMeter occupied={openWork.occupiedSlots} required={openWork.requiredPeople} />
        </div>
        <div className="open-work-stat">
          <span>Người đã nhận việc</span>
          <strong>{openWork.acceptedCount}</strong>
          <small>Người đang thực hiện công việc.</small>
        </div>
        </> : null}
        {task.myRequestStatus ? (
          <div className="open-work-stat">
            <span>Trạng thái yêu cầu của bạn</span>
            <div style={{ marginTop: 6 }}>
              <StatusBadge value={task.myRequestStatus} kind="requestStatus" />
            </div>
            {myHint ? <small>{myHint}</small> : null}
          </div>
        ) : null}
      </div> : null}

      {stateHint ? (
        <div className="task-alert task-alert-info" role="status">
          <Clock size={16} />
          <span>{stateHint}</span>
        </div>
      ) : null}

      {feedback ? (
        <div
          className={
            feedback.kind === "success"
              ? "task-alert task-alert-success"
              : feedback.kind === "warning"
                ? "task-alert task-alert-warning"
                : feedback.kind === "info"
                  ? "task-alert task-alert-info"
                  : "task-alert task-alert-error"
          }
          role={feedback.kind === "success" ? "status" : "alert"}
        >
          {feedback.kind === "success" ? (
            <CheckCircle2 size={16} />
          ) : feedback.kind === "warning" ? (
            <Clock size={16} />
          ) : (
            <AlertCircle size={16} />
          )}
          <div>
            <span>{feedback.message}</span>
            {feedback.kind === "conflict" ? (
              <div>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ marginTop: 8 }}
                  onClick={() => window.location.reload()}
                >
                  <RotateCw size={14} />
                  <span>Tải lại trang</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {!isManager ? (
        <div className="open-work-eligibility">
          <strong>Mức phù hợp của bạn (chỉ tham khảo)</strong>
          <small>
            Bạn vẫn có thể đăng ký khi chưa khớp vai trò hoặc kỹ năng.
          </small>
          {eligibility ? (
            <small>
              Vai trò phù hợp: {matchedRoleCount}
              {missingRoleNames.length > 0
                ? ` · Vai trò còn thiếu: ${missingRoleNames.join(", ")}`
                : ""}
              {missingSkillCount > 0
                ? ` · Kỹ năng còn thiếu: ${missingSkillCount}`
                : ""}
            </small>
          ) : null}
          {blockedLabel ? (
            <small>
              <strong>Lưu ý:</strong> {blockedLabel}
            </small>
          ) : null}
        </div>
      ) : null}

      {!dataReady ? <p className="helper-note" role="alert">Chưa tải đủ dữ liệu nhận việc. Vui lòng tải lại trang trước khi thao tác.</p> : null}
      {dataReady && !isManager && eligibility && !eligibility.canApply && !eligibility.blockedReason ? (
        <p className="helper-note">Bạn chưa đủ điều kiện đăng ký công việc này.</p>
      ) : null}
      <div className="open-work-actions">
        {canOpen ? (
          <button
            type="button"
            className="button button-primary"
            onClick={handleOpen}
            disabled={pendingAction !== null || refreshPending}
          >
            {pendingAction === "open" ? (
              <Loader2 size={15} className="task-spin" />
            ) : (
              <Unlock size={15} />
            )}
            <span>{pendingAction === "open" ? "Đang mở..." : "Mở đăng ký"}</span>
          </button>
        ) : null}

        {canClose ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={handleClose}
            disabled={pendingAction !== null || refreshPending}
          >
            {pendingAction === "close" ? (
              <Loader2 size={15} className="task-spin" />
            ) : (
              <Lock size={15} />
            )}
            <span>{pendingAction === "close" ? "Đang đóng..." : "Đóng đăng ký"}</span>
          </button>
        ) : null}

        {canRequest ? (
          <button
            type="button"
            className="button button-primary"
            onClick={handleApply}
            disabled={pendingAction !== null || refreshPending || task.myRequestStatus === "PENDING"}
          >
            {pendingAction === "apply" ? (
              <Loader2 size={15} className="task-spin" />
            ) : (
              <Send size={15} />
            )}
            <span>
              {task.myRequestStatus === "PENDING"
                ? "Đã gửi yêu cầu"
                : pendingAction === "apply"
                  ? "Đang gửi..."
                  : "Gửi yêu cầu nhận việc"}
            </span>
          </button>
        ) : null}

        {canWithdraw && task.myRequestStatus === "PENDING" ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={handleWithdraw}
            disabled={pendingAction !== null || refreshPending}
          >
            {pendingAction === "withdraw" ? (
              <Loader2 size={15} className="task-spin" />
            ) : (
              <Undo2 size={15} />
            )}
            <span>{pendingAction === "withdraw" ? "Đang rút..." : "Rút yêu cầu"}</span>
          </button>
        ) : null}
      </div>

      {isManager ? (
        <div>
          <div className="section-header" style={{ marginBottom: 8 }}>
            <div>
              <strong style={{ fontSize: 13 }}>Yêu cầu đang chờ duyệt</strong>
            </div>
            <span className="count-label">{pendingRequests.length} yêu cầu</span>
          </div>
          {pendingRequests.length === 0 ? (
            <p className="open-work-empty">{dataReady ? "Chưa có yêu cầu nhận việc nào đang chờ duyệt." : "Chưa tải được danh sách yêu cầu."}</p>
          ) : (
            <div className="open-work-requests">
              {pendingRequests.map((request) => {
                const requesterName =
                  memberNames.get(request.requesterUserId) ?? "Thành viên trong nhóm";
                const rejectOpen = endingId === request.id;
                return (
                  <article className="open-work-request" key={request.id}>
                    <div className="open-work-request-head">
                      <div>
                        <strong style={{ fontSize: 12.5 }}>{requesterName}</strong>
                        <p className="open-work-request-meta">
                          Gửi lúc {formatDateTimeVn(request.createdAt)}
                          {request.reason ? ` · Lý do: ${request.reason}` : ""}
                        </p>
                      </div>
                      <StatusBadge value={request.status} kind="requestStatus" />
                    </div>

                    {canApprove || canReject ? (
                      <div className="open-work-inline">
                        {canApprove ? (
                          <label className="field">
                            Vai trò trong công việc (không bắt buộc)
                            <select
                              value={approveRole[request.id] ?? ""}
                              onChange={(event) =>
                                setApproveRole((current) => ({
                                  ...current,
                                  [request.id]: event.target.value,
                                }))
                              }
                              disabled={pendingAction !== null || refreshPending}
                            >
                              <option value="">Không gán vai trò</option>
                              {roles.map((role) => (
                                <option key={role.id} value={role.id}>
                                  {role.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}

                        {rejectOpen ? (
                          <>
                            <label className="field">
                              Lý do từ chối (bắt buộc)
                              <textarea
                                value={rejectReason}
                                onChange={(event) => setRejectReason(event.target.value)}
                                placeholder="Nêu ngắn gọn lý do từ chối yêu cầu"
                                disabled={pendingAction !== null || refreshPending}
                              />
                            </label>
                            <div className="button-row">
                              <button
                                type="button"
                                className="button button-primary"
                                onClick={() => handleReject(request)}
                                disabled={
                                  pendingAction !== null ||
                                  rejectReason.trim().length === 0
                                }
                              >
                                {pendingAction === `reject:${request.id}` ? (
                                  <Loader2 size={14} className="task-spin" />
                                ) : (
                                  <XCircle size={14} />
                                )}
                                <span>Xác nhận từ chối</span>
                              </button>
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() => {
                                  setEndingId(null);
                                  setRejectReason("");
                                }}
                                disabled={pendingAction !== null || refreshPending}
                              >
                                Hủy
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="button-row">
                            {canApprove ? (
                              <button
                                type="button"
                                className="button button-primary"
                                onClick={() => handleApprove(request)}
                                disabled={pendingAction !== null || refreshPending}
                              >
                                {pendingAction === `approve:${request.id}` ? (
                                  <Loader2 size={14} className="task-spin" />
                                ) : (
                                  <CheckCircle2 size={14} />
                                )}
                                <span>Duyệt</span>
                              </button>
                            ) : null}
                            {canReject ? (
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() => {
                                  setEndingId(request.id);
                                  setRejectReason("");
                                }}
                                disabled={pendingAction !== null || refreshPending}
                              >
                                <XCircle size={14} />
                                <span>Từ chối</span>
                              </button>
                            ) : null}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {isManager && state === "CLOSED" ? (
        <p className="helper-note" style={{ margin: 0 }}>
          <Users size={13} style={{ display: "inline", marginRight: 4 }} />
          Đăng ký đã đóng. Trưởng nhóm có thể mở lại nếu công việc vẫn còn thiếu
          người thực hiện.
        </p>
      ) : null}
    </section>
  );
}

export default TaskOpenWorkPanel;
