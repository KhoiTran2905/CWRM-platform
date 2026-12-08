import Link from "next/link";
import { RequestListRetry } from "./request-list-retry";
import { Clock, Inbox, Users } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTimeVn } from "@/components/task/task-format";
import type { Task, TaskOpenWork } from "@/lib/task/contract";
import type { OpenWorkRequest, RequestStatus } from "@/lib/assignment/contract";

interface LabelOption {
  id: string;
  name: string;
}

export interface OpenWorkBoardProps {
  tasks: Task[];
  myRequests: OpenWorkRequest[];
  managerRequests: OpenWorkRequest[] | null;
  managerError?: string;
  isManager: boolean;
  roles: LabelOption[];
  skills: LabelOption[];
}

function stateLabel(
  openWork: TaskOpenWork | null | undefined,
): string {
  if (!openWork) return "Chưa mở đăng ký";
  switch (openWork.state) {
    case "OPEN":
      return "Đang mở đăng ký";
    case "TEMPORARILY_FULL":
      return "Tạm đầy chỗ";
    case "CLOSED":
      return openWork.closedReason === "FILLED"
        ? "Đã đóng — đủ người"
        : "Đã đóng";
    case "NOT_OPENED":
    default:
      return "Chưa mở đăng ký";
  }
}

function stateBadgeClass(openWork: TaskOpenWork | null | undefined): string {
  const state = openWork?.state ?? "NOT_OPENED";
  if (state === "OPEN") return "task-badge task-badge-inprogress";
  if (state === "TEMPORARILY_FULL") return "task-badge task-badge-review";
  if (state === "CLOSED") {
    return openWork?.closedReason === "FILLED"
      ? "task-badge task-badge-done"
      : "task-badge task-badge-blocked";
  }
  return "task-badge task-badge-todo";
}

function latestStatus(
  task: Task,
  myRequests: OpenWorkRequest[],
): RequestStatus | null {
  const forTask = myRequests
    .filter((request) => request.taskId === task.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return forTask[0]?.status ?? task.myRequestStatus;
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
  const visible = Math.min(safeRequired, 12);
  const filled = Math.min(safeOccupied, visible);
  return (
    <span className="capacity-slots" style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span
        role="img"
        aria-label={`${safeOccupied}/${safeRequired} chỗ đã giữ`}
        style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
      >
        {Array.from({ length: visible }, (_, index) => (
          <span
            key={index}
            style={
              index < filled
                ? { width: 14, height: 5, borderRadius: 3, background: "var(--success-text)" }
                : { width: 14, height: 5, borderRadius: 3, border: "1px dashed var(--border-strong)", background: "transparent" }
            }
          />
        ))}
      </span>
      <span className="count-label" style={{ fontSize: 12 }}>
        Đã giữ {safeOccupied}/{safeRequired} chỗ
      </span>
    </span>
  );
}

function resolveNames(ids: string[], options: LabelOption[]): string[] {
  const byId = new Map(options.map((option) => [option.id, option.name]));
  return ids
    .map((id) => byId.get(id))
    .filter((name): name is string => Boolean(name));
}

export function OpenWorkBoard({
  tasks,
  myRequests,
  managerRequests,
  managerError,
  isManager,
  roles,
  skills,
}: OpenWorkBoardProps) {
  const pendingQueue = (managerRequests ?? [])
    .filter((request) => request.status === "PENDING")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="open-work-board" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="panel panel-fill">
        <div className="section-header">
          <div>
            <h2>Công việc nhận tự do ({tasks.length})</h2>
            <span className="count-label">
              Điều kiện vai trò và kỹ năng chỉ mang tính tham khảo, không chặn gửi yêu cầu.
            </span>
          </div>
        </div>

        {tasks.length === 0 ? (
          <p className="helper-note" style={{ margin: 0, padding: "20px 8px" }}>
            <Inbox size={14} style={{ display: "inline", marginRight: 6 }} />
            Hiện chưa có công việc nhận việc tự do nào trong không gian làm việc này.
          </p>
        ) : (
          <div className="card-grid" style={{ paddingRight: 4 }}>
            {tasks.map((task) => {
              const openWork = task.openWork;
              const status = latestStatus(task, myRequests);
              const pendingCount = isManager
                ? openWork?.pendingRequestCount ??
                  managerRequests?.filter(
                    (request) =>
                      request.taskId === task.id && request.status === "PENDING",
                  ).length ?? null
                : null;
              const roleNames = resolveNames(task.requiredRoleIds, roles);
              const skillNames = resolveNames(task.requiredSkillIds, skills);
              const latestRequest = myRequests
                .filter((request) => request.taskId === task.id)
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
              const cta =
                isManager
                  ? "Quản lý đăng ký"
                  : status === "PENDING"
                    ? "Xem yêu cầu"
                    : openWork?.state === "OPEN"
                      ? "Xem và gửi yêu cầu"
                      : "Xem chi tiết";

              return (
                <article className="panel opportunity-card" key={task.id} style={{ margin: 0 }}>
                  <div className="task-card-top">
                    <span className="task-id">{task.teamName}</span>
                    <span className={stateBadgeClass(openWork)}>
                      {stateLabel(openWork)}
                    </span>
                  </div>

                  <h2 style={{ fontSize: 14, marginBottom: 10 }}>
                    <Link className="text-link" href={`/tasks/${task.id}`} style={{ fontSize: 14 }}>
                      {task.title}
                    </Link>
                  </h2>

                  <div style={{ marginBottom: 10 }}>
                    <SlotMeter
                      occupied={openWork?.occupiedSlots ?? task.occupiedSlots ?? 0}
                      required={openWork?.requiredPeople ?? task.requiredPeople}
                    />
                  </div>

                  <div className="requirement-row" style={{ fontSize: 12, gap: 10, marginBottom: 8 }}>
                    <span>
                      Vai trò: <strong>{roleNames.length > 0 ? roleNames.join(", ") : "Không bắt buộc"}</strong>
                    </span>
                    <span>
                      Kỹ năng: <strong>{skillNames.length > 0 ? skillNames.join(", ") : "Không bắt buộc"}</strong>
                    </span>
                  </div>

                  {!isManager ? <div className="badge-row" style={{ marginBottom: 8 }}>
                    {status ? (
                      <>
                        <StatusBadge value={status} kind="requestStatus" />
                        <span className="count-label" style={{ fontSize: 12 }}>
                          Trạng thái yêu cầu của bạn
                        </span>
                      </>
                    ) : (
                      <span className="count-label" style={{ fontSize: 12 }}>
                        Bạn chưa gửi yêu cầu nhận việc.
                      </span>
                    )}
                  </div> : null}

                  {latestRequest?.decisionReason ? (
                    <p className="helper-note" style={{ margin: "0 0 8px", fontSize: 12 }}>
                      Phản hồi từ trưởng nhóm: {latestRequest.decisionReason}
                    </p>
                  ) : null}

                  {isManager && typeof pendingCount === "number" && pendingCount > 0 ? (
                    <p className="helper-note" style={{ margin: "0 0 8px", fontSize: 12 }}>
                      <Clock size={13} style={{ display: "inline", marginRight: 4 }} />
                      {pendingCount} yêu cầu đang chờ duyệt.
                    </p>
                  ) : null}

                  <div className="button-row">
                    <Link
                      className="button button-primary"
                      href={`/tasks/${task.id}`}
                      style={{ minHeight: 28, fontSize: 12, padding: "0 10px" }}
                    >
                      {cta}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {isManager ? (
        <section className="panel" aria-labelledby="pending-queue-heading">
          <div className="section-header">
            <div>
              <p className="eyebrow">HÀNG CHỜ DUYỆT</p>
              <h2 id="pending-queue-heading">Yêu cầu nhận việc đang chờ</h2>
            </div>
            {managerRequests !== null && <span className="count-label">{pendingQueue.length} yêu cầu</span>}
          </div>

          {managerRequests === null ? <RequestListRetry message={managerError ?? "Chưa tải được hàng chờ duyệt. Vui lòng thử lại."} /> : pendingQueue.length === 0 ? (
            <p className="helper-note" style={{ margin: 0 }}>
              <Users size={14} style={{ display: "inline", marginRight: 6 }} />
              Không có yêu cầu nhận việc nào đang chờ duyệt.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {pendingQueue.map((request) => (
                <div
                  key={request.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                    padding: "10px 12px",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    background: "var(--card-soft)",
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 12.5 }}>{request.taskTitle}</strong>
                    <p className="helper-note" style={{ margin: "3px 0 0", fontSize: 12 }}>
                      Gửi lúc {formatDateTimeVn(request.createdAt)}
                      {request.reason ? ` · Lý do: ${request.reason}` : ""}
                    </p>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <StatusBadge value={request.status} kind="requestStatus" />
                    <Link className="text-link" href={`/tasks/${request.taskId}`}>
                      Duyệt tại công việc
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

export default OpenWorkBoard;
