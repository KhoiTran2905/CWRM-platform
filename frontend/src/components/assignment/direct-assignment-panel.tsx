"use client";

import { collectComplete, type CollectedItems } from "@/lib/assignment/pagination";

import Link from "next/link";
import { isAccessLoss } from "@/lib/assignment/access-loss";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTimeVn } from "@/components/task/task-format";
import type { Task } from "@/components/task/types";
import {
  createDirectAssignments,
  listTaskAssignments,
  managerEndAssignment,
  toAssignmentErrorInfo,
  updateAssignmentTaskRole,
  type Assignment,
  type AssignmentErrorInfo,
  type AssignmentSource,
} from "@/lib/assignment";

export interface DirectAssignmentPanelProps {
  task: Task;
  initialAssignments: CollectedItems<Assignment> | null;
  initialError: AssignmentErrorInfo | null;
  teamMembers: Array<{ userId: string; displayName: string }>;
  roles: Array<{ id: string; name: string }>;
  canManage: boolean;
}

const STATUS_LABELS: Record<Assignment["status"], string> = {
  PENDING_ACCEPTANCE: "Chờ phản hồi",
  ACCEPTED: "Đã nhận việc",
  DECLINED: "Đã từ chối",
};

const SOURCE_LABELS: Record<AssignmentSource, string> = {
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

function invalidUserIdsOf(error: AssignmentErrorInfo): string[] {
  return Array.isArray(error.invalidUserIds) ? error.invalidUserIds : [];
}

function AssignmentErrorPanel({
  error,
  invalidNames = [],
  onReload,
  disabled,
}: {
  error: AssignmentErrorInfo;
  invalidNames?: string[];
  onReload: () => void;
  disabled: boolean;
}) {
  const canReload =
    error.status === 409 ||
    error.code === "VERSION_CONFLICT" ||
    error.code === "CAPACITY_EXCEEDED";

  return (
    <div className="task-alert task-alert-error" role="alert">
      <div>
        <strong>{error.message}</strong>
        {invalidNames.length > 0 && (
          <p>Thành viên không hợp lệ: {invalidNames.join(", ")}.</p>
        )}
        {error.code === "RESPONSIBILITY_REQUIRED" && (
          <p>
            Công việc cần còn ít nhất một người thực hiện (R) đã nhận việc. Hãy
            giao hoặc thay thế nhân sự trước khi kết thúc phân công cuối cùng.
          </p>
        )}
        {error.code === "ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW" && (
          <p>Công việc đang ở trạng thái chờ duyệt nên chưa thể thay đổi phân công.</p>
        )}
        {error.code === "CAPACITY_EXCEEDED" && (
          <p>Số vị trí đã sử dụng hoặc đang giữ đã đạt giới hạn của công việc.</p>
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

export function DirectAssignmentPanel({
  task,
  initialAssignments,
  initialError,
  teamMembers,
  roles,
  canManage,
}: DirectAssignmentPanelProps) {
  const router = useRouter();
  const [refreshPending, startRefresh] = useTransition();
  const [pageData, setPageData] = useState<CollectedItems<Assignment> | null>(initialAssignments);
  const [loadError, setLoadError] = useState<AssignmentErrorInfo | null>(initialError);
  const [actionError, setActionError] = useState<AssignmentErrorInfo | null>(null);
  const [loading, setLoading] = useState(!initialAssignments && !initialError);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [createRoleId, setCreateRoleId] = useState("");
  const [endingId, setEndingId] = useState<string | null>(null);
  const [endReason, setEndReason] = useState("");
  const [roleEditId, setRoleEditId] = useState<string | null>(null);
  const [roleValue, setRoleValue] = useState("");
  const [roleReason, setRoleReason] = useState("");

  const loadSequence = useRef(0);
  const busyRef = useRef(false);

  const loadAssignments = useCallback(async () => {
    const sequence = loadSequence.current + 1;
    loadSequence.current = sequence;
    try {
      const data = await collectComplete<Assignment>((page, pageSize) => listTaskAssignments(task.id, { page, pageSize }));
      if (sequence !== loadSequence.current) return;
      setPageData(data);
      setLoadError(null);
    } catch (error) {
      if (sequence !== loadSequence.current) return;
      const info = toAssignmentErrorInfo(error); setLoadError(info);
      if (isAccessLoss(info)) setPageData(null);
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [task.id]);

  useEffect(() => {
    if (initialAssignments || initialError) return;
    let active = true;
    const sequence = loadSequence.current + 1;
    loadSequence.current = sequence;
    collectComplete<Assignment>((page, pageSize) => listTaskAssignments(task.id, { page, pageSize }))
      .then((data) => {
        if (!active || sequence !== loadSequence.current) return;
        setPageData(data);
        setLoadError(null);
      })
      .catch((error) => {
        if (!active || sequence !== loadSequence.current) return;
        const info = toAssignmentErrorInfo(error); setLoadError(info);
      if (isAccessLoss(info)) setPageData(null);
      })
      .finally(() => {
        if (active && sequence === loadSequence.current) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialAssignments, initialError, task.id]);

  // Khi Server Component trả Task.version mới (ví dụ vừa duyệt yêu cầu Open Work ở
  // panel bên cạnh) thì tải lại danh sách phân công để không hiển thị dữ liệu cũ.
  const syncedTaskVersion = useRef(task.version);
  useEffect(() => {
    if (syncedTaskVersion.current === task.version) return;
    syncedTaskVersion.current = task.version;
    void loadAssignments();
  }, [task.version, loadAssignments]);

  useEffect(() => {
    const onChange = () => { void loadAssignments(); };
    window.addEventListener("cwrm:assignments-changed", onChange);
    return () => window.removeEventListener("cwrm:assignments-changed", onChange);
  }, [loadAssignments]);

  const reloadAssignments = useCallback(() => {
    setLoading(true);
    void loadAssignments().then(() => startRefresh(() => router.refresh()));
  }, [loadAssignments, router]);

  const refreshAfterMutation = useCallback(async () => {
    await loadAssignments();
    startRefresh(() => router.refresh());
  }, [loadAssignments, router]);

  const runAction = useCallback(
    async (key: string, action: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyAction(key);
      setActionError(null);
      setNotice(null);
      try {
        await action();
      } catch (error) {
        const info = toAssignmentErrorInfo(error); setActionError(info);
        if (isAccessLoss(info)) { loadSequence.current += 1; setPageData(null); setLoadError(info); setLoading(false); setShowCreateForm(false); setEndingId(null); setRoleEditId(null); router.refresh(); }
      } finally {
        busyRef.current = false;
        setBusyAction(null);
      }
    },
    [router],
  );

  const items = useMemo(() => pageData?.items ?? [], [pageData]);
  const teamMemberNames = useMemo(
    () => new Map(teamMembers.map((member) => [member.userId, member.displayName])),
    [teamMembers],
  );

  const counts = useMemo(() => {
    let accepted = 0;
    let pendingDirect = 0;
    let ended = 0;
    for (const assignment of items) {
      if (assignment.endedAt) {
        ended += 1;
      } else if (assignment.status === "ACCEPTED") {
        accepted += 1;
      } else if (
        assignment.status === "PENDING_ACCEPTANCE" &&
        assignment.source === "DIRECT"
      ) {
        pendingDirect += 1;
      } else if (assignment.status === "DECLINED") {
        ended += 1;
      }
    }
    return { accepted, pendingDirect, ended };
  }, [items]);

  const occupiedSlots =
    typeof task.occupiedSlots === "number"
      ? task.occupiedSlots
      : counts.accepted + counts.pendingDirect;
  const freeSlots = Math.max(0, task.requiredPeople - occupiedSlots);
  const partialList = typeof pageData?.total === "number" && pageData.total > items.length;

  const activeUserIds = useMemo(
    () =>
      new Set(
        items
          .filter(
            (assignment) =>
              !assignment.endedAt &&
              (assignment.status === "ACCEPTED" ||
                (assignment.status === "PENDING_ACCEPTANCE" &&
                  assignment.source === "DIRECT")),
          )
          .map((assignment) => assignment.userId),
      ),
    [items],
  );

  const actions = task.availableActions ?? [];
  const canCreate =
    canManage && !loadError && !loading && !refreshPending && actions.includes("CREATE_DIRECT_ASSIGNMENT") && freeSlots > 0;
  const canEnd = canManage && !loadError && !loading && !refreshPending && actions.includes("END_ASSIGNMENT");
  const canUpdateRole = canManage && !loadError && !loading && !refreshPending && actions.includes("UPDATE_TASK_ROLE");

  function toggleUser(userId: string) {
    setSelectedUserIds((current) =>
      current.includes(userId)
        ? current.filter((item) => item !== userId)
        : [...current, userId],
    );
  }

  function openCreateForm() {
    setActionError(null);
    setNotice(null);
    setSelectedUserIds([]);
    setCreateRoleId("");
    setShowCreateForm(true);
  }

  function submitCreate() {
    if (selectedUserIds.length === 0) return;
    void runAction("create", async () => {
      const input = createRoleId
        ? {
            userIds: selectedUserIds,
            taskRoleId: createRoleId,
            expectedVersion: task.version,
          }
        : { userIds: selectedUserIds, expectedVersion: task.version };
      await createDirectAssignments(task.id, input);
      setNotice("Đã gửi lời mời nhận việc. Các vị trí đang chờ phản hồi sẽ được giữ chỗ.");
      setShowCreateForm(false);
      setSelectedUserIds([]);
      setCreateRoleId("");
      await refreshAfterMutation();
    });
  }

  function openEndForm(assignment: Assignment) {
    setActionError(null);
    setNotice(null);
    setRoleEditId(null);
    setEndingId(assignment.id);
    setEndReason("");
  }

  function submitEnd(assignment: Assignment) {
    const reason = endReason.trim();
    if (!reason) return;
    void runAction(`end:${assignment.id}`, async () => {
      await managerEndAssignment(assignment.id, {
        reason,
        expectedVersion: assignment.version,
      });
      setNotice(
        assignment.status === "PENDING_ACCEPTANCE"
          ? "Đã hủy lời mời nhận việc."
          : "Đã kết thúc phân công.",
      );
      setEndingId(null);
      setEndReason("");
      await refreshAfterMutation();
    });
  }

  function openRoleForm(assignment: Assignment) {
    setActionError(null);
    setNotice(null);
    setEndingId(null);
    setRoleEditId(assignment.id);
    setRoleValue(assignment.taskRoleId ?? "");
    setRoleReason("");
  }

  function submitRole(assignment: Assignment) {
    const reason = roleReason.trim();
    if (!reason) return;
    void runAction(`role:${assignment.id}`, async () => {
      await updateAssignmentTaskRole(assignment.id, {
        taskRoleId: roleValue || null,
        reason,
        expectedVersion: assignment.version,
      });
      setNotice("Đã cập nhật vai trò trong công việc.");
      setRoleEditId(null);
      setRoleValue("");
      setRoleReason("");
      await refreshAfterMutation();
    });
  }

  const invalidActionNames = actionError
    ? invalidUserIdsOf(actionError).map(
        (userId) =>
          teamMemberNames.get(userId) ?? "một thành viên không còn hoạt động",
      )
    : [];

  if (isAccessLoss(loadError) || isAccessLoss(actionError)) return <section className="panel" role="alert"><p>{(loadError ?? actionError)?.message}</p><button className="button button-secondary" onClick={() => window.location.reload()}>Tải lại quyền truy cập</button></section>;
  return (
    <section className="panel assignment-panel" aria-labelledby="assignment-panel-heading">
      <style>{`
        .assignment-panel .section-header { flex-wrap: wrap; gap: 10px; }
        .assignment-panel { display: flex; flex-direction: column; gap: 14px; }
        .assignment-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); gap: 8px; }
        .assignment-stat { padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-soft); }
        .assignment-stat span { display: block; font-size: 12px; color: var(--muted); font-weight: 650; }
        .assignment-stat strong { display: block; margin-top: 2px; font-size: 18px; color: var(--heading); }
        .assignment-stat small { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); }
        .assignment-form { display: grid; gap: 10px; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-soft); }
        .assignment-form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
        .assignment-member-grid { display: flex; flex-direction: column; gap: 6px; max-height: 190px; overflow-y: auto; padding: 8px 10px; border: 1px solid var(--border); border-radius: 7px; background: var(--card); }
        .assignment-member { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text); }
        .assignment-member input { width: 15px; height: 15px; accent-color: var(--primary); }
        .assignment-list { display: flex; flex-direction: column; gap: 8px; }
        .assignment-row { padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-soft); }
        .assignment-row-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
        .assignment-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
        .assignment-inline-form { display: grid; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--border); }
        .assignment-meta { margin: 3px 0 0; font-size: 12px; color: var(--muted); }
        .assignment-form textarea { min-height: 64px; resize: vertical; }
        .assignment-empty { margin: 0; font-size: 12.5px; color: var(--muted); }
        @media (max-width: 640px) {
          .assignment-actions .button { flex: 1 1 auto; justify-content: center; }
          .assignment-form-row { grid-template-columns: 1fr; }
        }
      `}</style>

      <div className="section-header">
        <div>
          <p className="eyebrow">PHÂN CÔNG</p>
          <h2 id="assignment-panel-heading">Người thực hiện và vị trí</h2>
        </div>
        {canCreate && (
          <button
            type="button"
            className="button button-primary"
            onClick={openCreateForm}
            disabled={busyAction !== null || showCreateForm}
          >
            Giao việc trực tiếp
          </button>
        )}
      </div>


      <div className="assignment-summary">
        <div className="assignment-stat">
          <span>Vị trí đang dùng</span>
          <strong>
            {occupiedSlots}/{task.requiredPeople}
          </strong>
          <small>
            Còn trống {freeSlots} vị trí
            {partialList ? " · số liệu chi tiết theo trang đang tải" : ""}
          </small>
        </div>
        <div className="assignment-stat">
          <span>Đã nhận việc</span>
          <strong>{counts.accepted}</strong>

        </div>
        <div className="assignment-stat">
          <span>Chờ phản hồi</span>
          <strong>{counts.pendingDirect}</strong>

        </div>

      </div>

      {loadError && (
        <AssignmentErrorPanel
          error={loadError}
          onReload={reloadAssignments}
          disabled={busyAction !== null || refreshPending}
        />
      )}
      {actionError && (
        <AssignmentErrorPanel
          error={actionError}
          invalidNames={invalidActionNames}
          onReload={reloadAssignments}
          disabled={busyAction !== null || refreshPending}
        />
      )}

      {notice && (
        <div className="task-alert task-alert-success" role="status">
          <div>
            <strong>{notice}</strong>
          </div>
        </div>
      )}

      {showCreateForm && canCreate && (
        <div className="assignment-form">
          <div className="assignment-form-row">
            <label className="field">
              Vai trò trong công việc (không bắt buộc)
              <select
                value={createRoleId}
                onChange={(event) => setCreateRoleId(event.target.value)}
                disabled={busyAction !== null || refreshPending}
              >
                <option value="">Không gán vai trò</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <span className="field" style={{ marginBottom: 6 }}>
              Chọn thành viên trong team
            </span>
            <div className="assignment-member-grid">
              {teamMembers.length === 0 ? (
                <p className="assignment-empty">Team chưa có thành viên đang hoạt động.</p>
              ) : (
                teamMembers.map((member) => {
                  const disabled = activeUserIds.has(member.userId);
                  return (
                    <label className="assignment-member" key={member.userId}>
                      <input
                        type="checkbox"
                        checked={selectedUserIds.includes(member.userId)}
                        onChange={() => toggleUser(member.userId)}
                        disabled={disabled || busyAction !== null}
                      />
                      <span>{member.displayName}</span>
                      {disabled && <span className="assignment-meta">Đã có phân công hiệu lực</span>}
                    </label>
                  );
                })
              )}
            </div>
            <p className="assignment-meta">
              Lời mời trực tiếp giữ chỗ ngay khi gửi. Chỉ khi thành viên chấp nhận
              thì họ mới trở thành người thực hiện (R).
            </p>
          </div>
          <div className="assignment-actions">
            <button
              type="button"
              className="button button-primary"
              onClick={submitCreate}
              disabled={
                busyAction !== null ||
                selectedUserIds.length === 0 ||
                freeSlots === 0
              }
            >
              {busyAction === "create" ? "Đang gửi..." : "Gửi lời mời"}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setShowCreateForm(false)}
              disabled={busyAction !== null || refreshPending}
            >
              Hủy
            </button>
          </div>
        </div>
      )}

      <div className="assignment-list">
        {loading && items.length === 0 ? (
          <p className="assignment-empty">Đang tải danh sách phân công...</p>
        ) : items.length === 0 ? (
          <p className="assignment-empty">Công việc chưa có phân công nào.</p>
        ) : (
          items.map((assignment) => {
            const isEnded = Boolean(assignment.endedAt) || assignment.status === "DECLINED";
                const displayStatus = assignment.endedAt
                  ? assignment.endedReason === "CANCELLED_BY_MANAGER" ? "Đã hủy lời mời"
                    : assignment.endedReason === "DECLINED" ? "Đã từ chối"
                    : assignment.endedReason === "WITHDRAWN" ? "Đã rút"
                    : assignment.endedReason === "REPLACED" ? "Đã thay thế" : "Đã kết thúc"
                  : STATUS_LABELS[assignment.status];
            const userName =
              teamMemberNames.get(assignment.userId) ?? "Thành viên trong team";
            return (
              <article className="assignment-row" key={assignment.id}>
                <div className="assignment-row-head">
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
                    <p className="assignment-meta">
                      <strong style={{ color: "var(--heading)" }}>{userName}</strong>
                      {" · "}
                      {displayStatus}
                      {assignment.respondedAt
                        ? ` · phản hồi ${formatDateTimeVn(assignment.respondedAt)}`
                        : ""}
                    </p>
                    {assignment.responseReason && (
                      <p className="assignment-meta">Lý do phản hồi: {assignment.responseReason}</p>
                    )}
                    {assignment.endedAt && (
                      <p className="assignment-meta">
                        Kết thúc {formatDateTimeVn(assignment.endedAt)}
                        {assignment.endedReason
                          ? ` · ${ENDED_REASON_LABELS[assignment.endedReason]}`
                          : ""}
                      </p>
                    )}
                  </div>
                  <Link className="text-link" href={`/tasks/${assignment.taskId}`}>
                    Mở công việc
                  </Link>
                </div>

                {!isEnded && (canEnd || canUpdateRole) && (
                  <div className="assignment-actions">
                    {canEnd && (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => openEndForm(assignment)}
                        disabled={busyAction !== null || endingId === assignment.id}
                      >
                        {assignment.status === "PENDING_ACCEPTANCE"
                          ? "Hủy lời mời"
                          : "Kết thúc phân công"}
                      </button>
                    )}
                    {canUpdateRole && (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => openRoleForm(assignment)}
                        disabled={busyAction !== null || roleEditId === assignment.id}
                      >
                        Đổi vai trò
                      </button>
                    )}
                  </div>
                )}

                {endingId === assignment.id && (
                  <div className="assignment-inline-form">
                    <label className="field">
                      Lý do kết thúc (bắt buộc)
                      <textarea
                        value={endReason}
                        onChange={(event) => setEndReason(event.target.value)}
                        placeholder="Ví dụ: thành viên chuyển sang công việc khác"
                        disabled={busyAction !== null || refreshPending}
                      />
                    </label>
                    <div className="assignment-actions">
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => submitEnd(assignment)}
                        disabled={busyAction !== null || endReason.trim().length === 0}
                      >
                        {busyAction === `end:${assignment.id}` ? "Đang xử lý..." : "Xác nhận"}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => {
                          setEndingId(null);
                          setEndReason("");
                        }}
                        disabled={busyAction !== null || refreshPending}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                {roleEditId === assignment.id && (
                  <div className="assignment-inline-form">
                    <label className="field">
                      Vai trò trong công việc
                      <select
                        value={roleValue}
                        onChange={(event) => setRoleValue(event.target.value)}
                        disabled={busyAction !== null || refreshPending}
                      >
                        <option value="">Không gán vai trò</option>
                        {roles.map((role) => (
                          <option key={role.id} value={role.id}>
                            {role.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      Lý do thay đổi (bắt buộc)
                      <textarea
                        value={roleReason}
                        onChange={(event) => setRoleReason(event.target.value)}
                        placeholder="Mô tả ngắn lý do cập nhật vai trò"
                        disabled={busyAction !== null || refreshPending}
                      />
                    </label>
                    <div className="assignment-actions">
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => submitRole(assignment)}
                        disabled={busyAction !== null || roleReason.trim().length === 0}
                      >
                        {busyAction === `role:${assignment.id}` ? "Đang xử lý..." : "Lưu vai trò"}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => {
                          setRoleEditId(null);
                          setRoleValue("");
                          setRoleReason("");
                        }}
                        disabled={busyAction !== null || refreshPending}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

export default DirectAssignmentPanel;
