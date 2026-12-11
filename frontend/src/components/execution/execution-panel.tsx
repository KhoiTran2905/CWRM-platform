"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getTask } from "@/lib/task/client";
import type { Task } from "@/lib/task/contract";
import {
  listTaskAssignments,
  toAssignmentErrorInfo,
  type Assignment,
} from "@/lib/assignment";
import { collectComplete } from "@/lib/assignment/pagination";
import {
  executionMutation,
  executionPatch,
  listBlockers,
  listProgressUpdates,
  listTaskComments,
  listTaskDependencies,
  listWorkUpdates,
} from "@/lib/execution/client";
import type {
  Blocker,
  ExecutionAction,
  ProgressUpdate,
  TaskComment,
  TaskDependency,
  WorkUpdate,
} from "@/lib/execution/contract";

type Member = { userId: string; displayName: string };
type EffortDraft = { estimate: string; remaining: string; reason: string };

const ACTION_MESSAGES: Record<string, string> = {
  PROGRESS_NOT_COMPLETE:
    "Cần đạt tiến độ 100% trước khi gửi nghiệm thu.",
  OPEN_BLOCKERS_EXIST:
    "Cần giải quyết hết trở ngại đang mở trước khi thực hiện.",
  WORK_UPDATE_DUPLICATE:
    "Nội dung trùng với Work Update gần nhất bạn vừa ghi.",
  EFFORT_ALLOCATION_EXCEEDED:
    "Tổng effort phân bổ vượt ước lượng của công việc.",
  DEPENDENCY_CYCLE:
    "Không thể thêm vì tạo chu trình phụ thuộc.",
  CROSS_WORKSPACE_DEPENDENCY:
    "Công việc tiền nhiệm phải cùng workspace.",
  PREDECESSOR_NOT_DONE:
    "Còn công việc tiền nhiệm chưa hoàn thành.",
  INVALID_STATE_TRANSITION:
    "Trạng thái công việc không phù hợp cho thao tác này.",
};

function messageOf(error: unknown): { status: number; text: string } {
  const info = toAssignmentErrorInfo(error);
  return {
    status: info.status,
    text: ACTION_MESSAGES[info.code] ?? info.message,
  };
}

function fmt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
}

function hoursOrNull(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return undefined;
  return value;
}

function draftFrom(assignment: Assignment, prev?: EffortDraft): EffortDraft {
  return {
    estimate:
      assignment.effortEstimateHours === null
        ? ""
        : String(assignment.effortEstimateHours),
    remaining:
      assignment.remainingEffortHours === null
        ? ""
        : String(assignment.remainingEffortHours),
    reason: prev?.reason ?? "",
  };
}

export function ExecutionPanel({
  task,
  currentUserId,
  isManager,
  members,
  managers,
  initialAssignments,
}: {
  task: Task;
  currentUserId: string;
  isManager: boolean;
  members: Member[];
  managers: Member[];
  initialAssignments: { items: Assignment[] } | null;
}) {
  const router = useRouter();
  const [taskData, setTaskData] = useState<Task>(task);
  const [progressUpdates, setProgressUpdates] = useState<ProgressUpdate[]>([]);
  const [blockers, setBlockers] = useState<Blocker[]>([]);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [workUpdates, setWorkUpdates] = useState<WorkUpdate[]>([]);
  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>(
    initialAssignments?.items ?? [],
  );
  const [effortDrafts, setEffortDrafts] = useState<Record<string, EffortDraft>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [accessLost, setAccessLost] = useState(false);

  const [progressValue, setProgressValue] = useState("");
  const [progressNote, setProgressNote] = useState("");
  const [interventionReason, setInterventionReason] = useState("");
  const [interventionProgress, setInterventionProgress] = useState("");
  const [interventionActual, setInterventionActual] = useState("");
  const [blockerCause, setBlockerCause] = useState("");
  const [blockerImpact, setBlockerImpact] = useState("");
  const [resolveNotes, setResolveNotes] = useState<Record<string, string>>({});
  const [blockReason, setBlockReason] = useState("");
  const [unblockReason, setUnblockReason] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [workContent, setWorkContent] = useState("");
  const [workUrl, setWorkUrl] = useState("");
  const [dependencyId, setDependencyId] = useState("");
  const [removeReasons, setRemoveReasons] = useState<Record<string, string>>(
    {},
  );

  const lock = useRef(false);
  const seq = useRef(0);

  const fetchAll = useCallback(async () => {
    const [current, progress, nextBlockers, nextComments, nextWork, deps, list] =
      await Promise.all([
        getTask(task.id),
        listProgressUpdates(task.id),
        listBlockers(task.id),
        listTaskComments(task.id),
        listWorkUpdates(task.id),
        listTaskDependencies(task.id),
        collectComplete<Assignment>((page, pageSize) =>
          listTaskAssignments(task.id, { page, pageSize }),
        ),
      ]);
    return {
      task: current,
      progressUpdates: progress.items,
      blockers: nextBlockers.items,
      comments: nextComments.items,
      workUpdates: nextWork.items,
      dependencies: deps.items,
      assignments: list.items,
    };
  }, [task.id]);

  const load = useCallback(async () => {
    const key = ++seq.current;
    let data;
    try {
      data = await fetchAll();
    } catch (cause) {
      if (key === seq.current && [401, 403, 404].includes(messageOf(cause).status)) {
        seq.current += 1;
        setAccessLost(true);
        setProgressUpdates([]);
        setBlockers([]);
        setComments([]);
        setWorkUpdates([]);
        setDependencies([]);
        setAssignments([]);
        setEffortDrafts({});
      }
      throw cause;
    }
    if (key !== seq.current) return;
    setAccessLost(false);
    setTaskData(data.task);
    setProgressUpdates(data.progressUpdates);
    setBlockers(data.blockers);
    setComments(data.comments);
    setWorkUpdates(data.workUpdates);
    setDependencies(data.dependencies);
    setAssignments(data.assignments);
    setEffortDrafts((prev) => {
      const next: Record<string, EffortDraft> = {};
      for (const assignment of data.assignments)
        next[assignment.id] = draftFrom(assignment, prev[assignment.id]);
      return next;
    });
  }, [fetchAll]);

  useEffect(() => {
    load().catch((cause) => {
      const message = messageOf(cause);
      setError(message.text);
    });
    return () => {
      seq.current += 1;
    };
  }, [load]);

  function clearAccessData() {
    seq.current += 1;
    setAccessLost(true);
    setProgressUpdates([]);
    setBlockers([]);
    setComments([]);
    setWorkUpdates([]);
    setDependencies([]);
    setAssignments([]);
    setEffortDrafts({});
  }

  async function run(
    action: ExecutionAction,
    id: string,
    body: unknown,
    success: string,
  ): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await executionMutation(action, id, body);
      setNotice(success);
      await load();
      window.dispatchEvent(new Event("cwrm:execution-changed"));
      router.refresh();
      return true;
    } catch (cause) {
      const message = messageOf(cause);
      setError(message.text);
      if ([401, 403, 404].includes(message.status)) clearAccessData();
      else if (message.status === 409) await load().catch(() => undefined);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function saveEffort(assignment: Assignment, kind: "effort" | "remaining") {
    const draft = effortDrafts[assignment.id];
    if (!draft) return;
    const raw = kind === "effort" ? draft.estimate : draft.remaining;
    const hours = hoursOrNull(raw);
    if (hours === undefined) {
      setError("Giờ phải là số không âm hoặc để trống.");
      return;
    }
    const reasonRequired = kind === "remaining" && isManager && assignment.userId !== currentUserId;
    if (reasonRequired && !draft.reason.trim()) {
      setError("Quản lý cần nhập lý do khi điều chỉnh effort còn lại thay người thực hiện.");
      return;
    }
    const body =
      kind === "effort"
        ? { estimateHours: hours, expectedVersion: assignment.version }
        : {
            remainingEffortHours: hours,
            expectedVersion: assignment.version,
            ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}),
          };
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await executionPatch(kind, assignment.id, body);
      setNotice(
        kind === "effort" ? "Đã cập nhật effort phân bổ." : "Đã cập nhật effort còn lại.",
      );
      await load();
      window.dispatchEvent(new Event("cwrm:execution-changed"));
      router.refresh();
    } catch (cause) {
      const message = messageOf(cause);
      setError(message.text);
      if ([401, 403, 404].includes(message.status)) clearAccessData();
      else if (message.status === 409) await load().catch(() => undefined);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const actions: readonly string[] = taskData.availableActions ?? [];
  const names = new Map<string, string>();
  if (taskData.accountableUser)
    names.set(taskData.accountableUser.userId, taskData.accountableUser.displayName);
  for (const user of taskData.responsibleUsers ?? [])
    names.set(user.userId, user.displayName);
  for (const member of [...members, ...managers])
    names.set(member.userId, member.displayName);
  const nameFor = (userId: string) =>
    userId === currentUserId ? "Bạn" : names.get(userId) ?? "Thành viên";
  const summary = new Map<string, string>();
  for (const item of [...(taskData.predecessors ?? []), ...(taskData.successors ?? [])])
    summary.set(item.taskId, item.title);

  async function submitUnblock(event: React.FormEvent) {
    event.preventDefault();
    const reason = unblockReason.trim();
    if (!reason) {
      setNotice(null);
      setError("Cần nhập lý do tiếp tục công việc.");
      return;
    }
    const saved = await run(
      "unblock",
      taskData.id,
      { expectedVersion: taskData.version, reason },
      "Đã xác nhận tiếp tục công việc.",
    );
    if (saved) setUnblockReason("");
  }

  function submitProgress(event: React.FormEvent) {
    event.preventDefault();
    const value = Number(progressValue);
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      setError("Tiến độ phải là số nguyên từ 0 đến 100.");
      return;
    }
    void run(
      "progress",
      taskData.id,
      {
        progress: value,
        expectedVersion: taskData.version,
        ...(progressNote.trim() ? { note: progressNote.trim() } : {}),
      },
      "Đã cập nhật tiến độ.",
    );
    setProgressValue("");
    setProgressNote("");
  }

  function submitIntervention(event: React.FormEvent) {
    event.preventDefault();
    const hasProgress = interventionProgress.trim() !== "";
    const hasActual = interventionActual.trim() !== "";
    const progress = hasProgress ? Number(interventionProgress) : undefined;
    const actual = hasActual ? Number(interventionActual) : undefined;
    if (!interventionReason.trim() || (!hasProgress && !hasActual)) {
      setError("Can thiệp cần lý do và tiến độ hoặc effort thực tế.");
      return;
    }
    if (
      (progress !== undefined && (!Number.isInteger(progress) || progress < 0 || progress > 100)) ||
      (actual !== undefined && (!Number.isFinite(actual) || actual < 0))
    ) {
      setError("Giá trị can thiệp không hợp lệ.");
      return;
    }
    void run(
      "intervention",
      taskData.id,
      {
        reason: interventionReason.trim(),
        expectedVersion: taskData.version,
        ...(progress !== undefined ? { progress } : {}),
        ...(actual !== undefined ? { effortActualHours: actual } : {}),
      },
      "Đã ghi can thiệp quản lý.",
    );
    setInterventionReason("");
    setInterventionProgress("");
    setInterventionActual("");
  }

  function submitBlocker(event: React.FormEvent) {
    event.preventDefault();
    if (!blockerCause.trim() || !blockerImpact.trim()) {
      setError("Cần nhập nguyên nhân và ảnh hưởng của trở ngại.");
      return;
    }
    void run(
      "blocker",
      taskData.id,
      { cause: blockerCause.trim(), impact: blockerImpact.trim() },
      "Đã báo trở ngại.",
    );
    setBlockerCause("");
    setBlockerImpact("");
  }

  if (accessLost) {
    return <section className="panel execution-panel" aria-labelledby="execution-heading">
      <h2 id="execution-heading">Tiến độ, trở ngại và trao đổi</h2>
      <p className="task-alert task-alert-error" role="alert">Không thể truy cập dữ liệu thực thi. Quyền truy cập có thể đã thay đổi.</p>
      <button className="button button-secondary" disabled={busy} onClick={() => { setError(null); load().catch(cause => setError(messageOf(cause).text)); }}>Tải lại quyền truy cập</button>
    </section>;
  }

  return (
    <section className="panel execution-panel" aria-labelledby="execution-heading">
      <style jsx>{`.execution-panel{min-width:0;margin-bottom:20px}.exec-grid{display:grid;gap:16px;margin-top:12px}.exec-card{border:1px solid var(--border);border-radius:8px;padding:14px;min-width:0}.exec-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.exec-list{display:flex;flex-direction:column;gap:8px;margin-top:10px}.exec-item{border:1px solid var(--border);border-radius:6px;padding:10px;min-width:0}.exec-form{display:grid;gap:10px;margin-top:12px}.exec-form input,.exec-form textarea,.exec-form select{max-width:100%}.exec-caption{font-size:12px;color:var(--muted)}.exec-tags{display:flex;gap:6px;flex-wrap:wrap}.exec-effort{display:grid;grid-template-columns:1fr 110px 110px;gap:8px;align-items:end}@media(max-width:640px){.exec-effort{grid-template-columns:1fr}}`}</style>
      <div className="section-header">
        <div>
          <p className="eyebrow">THỰC THI &amp; NGHIỆM THU</p>
          <h2 id="execution-heading">Tiến độ, trở ngại và trao đổi</h2>
        </div>
        <button
          className="button button-secondary"
          disabled={busy}
          onClick={() => {
            setError(null);
            load().catch((cause) => setError(messageOf(cause).text));
          }}
        >
          Tải lại thực thi
        </button>
      </div>

      {error && <div className="task-alert task-alert-error" role="alert">{error}</div>}
      {notice && <div className="task-alert task-alert-success" role="status">{notice}</div>}

      <p>
        Tiến độ hiện tại: <strong>{taskData.progress}%</strong> · Trở ngại đang mở:{" "}
        <strong style={{ color: taskData.openBlockerCount > 0 ? "#dc2626" : "inherit" }}>{taskData.openBlockerCount}</strong>
      </p>

      <div className="exec-grid">
        <article className="exec-card" aria-labelledby="exec-progress">
          <div className="exec-row"><h3 id="exec-progress">Tiến độ &amp; lịch sử</h3></div>
          {actions.includes("UPDATE_PROGRESS") && (
            <form className="exec-form" onSubmit={submitProgress}>
              <label className="field">Tiến độ (0–100)
                <input aria-label="Tiến độ mới" type="number" min={0} max={100} step={1} required value={progressValue} disabled={busy} onChange={(e) => setProgressValue(e.target.value)} />
              </label>
              <label className="field">Ghi chú (không bắt buộc)
                <textarea value={progressNote} maxLength={2000} disabled={busy} onChange={(e) => setProgressNote(e.target.value)} />
              </label>
              <button className="button button-primary" disabled={busy}>{busy ? "Đang lưu…" : "Cập nhật tiến độ"}</button>
            </form>
          )}
          {actions.includes("CREATE_MANAGEMENT_INTERVENTION") && (
            <details className="exec-form">
              <summary>Can thiệp quản lý có lý do</summary>
              <form className="exec-form" onSubmit={submitIntervention}>
                <label className="field">Lý do (bắt buộc)
                  <textarea required value={interventionReason} disabled={busy} onChange={(e) => setInterventionReason(e.target.value)} />
                </label>
                <label className="field">Tiến độ mới (0–100, bỏ trống nếu chỉ sửa effort)
                  <input type="number" min={0} max={100} step={1} value={interventionProgress} disabled={busy} onChange={(e) => setInterventionProgress(e.target.value)} />
                </label>
                <label className="field">Effort thực tế (giờ, bỏ trống nếu chỉ sửa tiến độ)
                  <input type="number" min={0} step="0.01" value={interventionActual} disabled={busy} onChange={(e) => setInterventionActual(e.target.value)} />
                </label>
                <button className="button button-secondary" disabled={busy}>Ghi can thiệp</button>
              </form>
            </details>
          )}
          <div className="exec-list">
            {progressUpdates.length === 0 ? (
              <p className="exec-caption">Chưa có lần cập nhật tiến độ.</p>
            ) : (
              progressUpdates.map((update) => (
                <div className="exec-item" key={update.id}>
                  <div className="exec-row">
                    <strong>{update.progress}%</strong>
                    <span className="exec-caption">{nameFor(update.authorUserId)} · {fmt(update.createdAt)}</span>
                  </div>
                  {update.note ? <p className="exec-caption">{update.note}</p> : null}
                </div>
              ))
            )}
          </div>
        </article>

        <article className="exec-card" aria-labelledby="exec-blockers">
          <div className="exec-row"><h3 id="exec-blockers">Trở ngại</h3></div>
          {actions.includes("CREATE_BLOCKER") && (
            <form className="exec-form" onSubmit={submitBlocker}>
              <label className="field">Nguyên nhân
                <textarea required value={blockerCause} disabled={busy} onChange={(e) => setBlockerCause(e.target.value)} />
              </label>
              <label className="field">Ảnh hưởng
                <textarea required value={blockerImpact} disabled={busy} onChange={(e) => setBlockerImpact(e.target.value)} />
              </label>
              <button className="button button-secondary" disabled={busy}>Báo trở ngại</button>
            </form>
          )}
          {actions.includes("BLOCK") && (
            <form className="exec-form" onSubmit={(e) => { e.preventDefault(); if (!blockReason.trim()) { setError("Cần nhập lý do chuyển sang trạng thái trở ngại."); return; } void run("block", taskData.id, { reason: blockReason.trim(), expectedVersion: taskData.version }, "Đã chuyển công việc sang trạng thái trở ngại."); setBlockReason(""); }}>
              <label className="field">Lý do chuyển BLOCKED
                <input required value={blockReason} disabled={busy} onChange={(e) => setBlockReason(e.target.value)} />
              </label>
              <button className="button button-secondary" disabled={busy}>Chuyển sang trở ngại</button>
            </form>
          )}
          {actions.includes("UNBLOCK") && (
            <form className="exec-form" onSubmit={submitUnblock}>
              <label className="field">Lý do tiếp tục (bắt buộc)
                <input required value={unblockReason} disabled={busy} onChange={(e) => setUnblockReason(e.target.value)} />
              </label>
              <button className="button button-primary" disabled={busy}>Tiếp tục công việc</button>
            </form>
          )}
          <div className="exec-list">
            {blockers.length === 0 ? (
              <p className="exec-caption">Không có trở ngại nào.</p>
            ) : (
              blockers.map((blocker) => (
                <div className="exec-item" key={blocker.id}>
                  <div className="exec-row">
                    <strong>{blocker.cause}</strong>
                    <span className={blocker.status === "OPEN" ? "task-pill" : "exec-caption"}>{blocker.status === "OPEN" ? "Đang mở" : "Đã giải quyết"}</span>
                  </div>
                  <p className="exec-caption">Ảnh hưởng: {blocker.impact}</p>
                  <p className="exec-caption">{nameFor(blocker.reportedByUserId)} báo lúc {fmt(blocker.openedAt)}
                    {blocker.resolvedAt ? ` · giải quyết ${fmt(blocker.resolvedAt)}` : ""}
                  </p>
                  {blocker.resolutionNote ? <p className="exec-caption">Ghi chú: {blocker.resolutionNote}</p> : null}
                  {blocker.status === "OPEN" && actions.includes("RESOLVE_BLOCKER") && (
                    <form className="exec-form" onSubmit={(e) => { e.preventDefault(); const note = resolveNotes[blocker.id]?.trim() ?? ""; void run("resolve", blocker.id, note ? { resolutionNote: note } : {}, "Đã giải quyết trở ngại."); setResolveNotes((prev) => ({ ...prev, [blocker.id]: "" })); }}>
                      <label className="field">Ghi chú giải quyết (A theo ngoại lệ phải nhập)
                        <input value={resolveNotes[blocker.id] ?? ""} disabled={busy} onChange={(e) => setResolveNotes((prev) => ({ ...prev, [blocker.id]: e.target.value }))} />
                      </label>
                      <button className="button button-secondary" disabled={busy}>Giải quyết</button>
                    </form>
                  )}
                </div>
              ))
            )}
          </div>
        </article>

        <article className="exec-card" aria-labelledby="exec-work">
          <div className="exec-row"><h3 id="exec-work">Work Update</h3></div>
          {actions.includes("CREATE_WORK_UPDATE") && (
            <form className="exec-form" onSubmit={(e) => { e.preventDefault(); if (!workContent.trim()) { setError("Nội dung Work Update không được để trống."); return; } void run("work-update", taskData.id, { content: workContent.trim(), ...(workUrl.trim() ? { outputUrl: workUrl.trim() } : {}) }, "Đã ghi Work Update."); setWorkContent(""); setWorkUrl(""); }}>
              <label className="field">Nội dung
                <textarea required maxLength={10000} value={workContent} disabled={busy} onChange={(e) => setWorkContent(e.target.value)} />
              </label>
              <label className="field">Đường dẫn kết quả (không bắt buộc)
                <input type="url" value={workUrl} disabled={busy} onChange={(e) => setWorkUrl(e.target.value)} />
              </label>
              <button className="button button-secondary" disabled={busy}>Ghi Work Update</button>
            </form>
          )}
          <div className="exec-list">
            {workUpdates.length === 0 ? (
              <p className="exec-caption">Chưa có Work Update.</p>
            ) : (
              workUpdates.map((update) => (
                <div className="exec-item" key={update.id}>
                  <div className="exec-row">
                    <strong>{nameFor(update.authorUserId)}</strong>
                    <span className="exec-caption">{fmt(update.createdAt)}</span>
                  </div>
                  <p style={{ whiteSpace: "pre-wrap" }}>{update.content}</p>
                  {update.outputUrl ? <a className="text-link" href={update.outputUrl} target="_blank" rel="noreferrer">Kết quả</a> : null}
                </div>
              ))
            )}
          </div>
        </article>

        <article className="exec-card" aria-labelledby="exec-comments">
          <div className="exec-row"><h3 id="exec-comments">Trao đổi</h3></div>
          {actions.includes("CREATE_COMMENT") && (
            <form className="exec-form" onSubmit={(e) => { e.preventDefault(); if (!commentBody.trim()) { setError("Nội dung trao đổi không được để trống."); return; } void run("comment", taskData.id, { body: commentBody.trim() }, "Đã gửi trao đổi."); setCommentBody(""); }}>
              <label className="field">Nội dung
                <textarea required maxLength={5000} value={commentBody} disabled={busy} onChange={(e) => setCommentBody(e.target.value)} />
              </label>
              <button className="button button-secondary" disabled={busy}>Gửi trao đổi</button>
            </form>
          )}
          <div className="exec-list">
            {comments.length === 0 ? (
              <p className="exec-caption">Chưa có trao đổi.</p>
            ) : (
              comments.map((comment) => (
                <div className="exec-item" key={comment.id}>
                  <div className="exec-row">
                    <strong>{nameFor(comment.authorUserId)}</strong>
                    <span className="exec-caption">{fmt(comment.createdAt)}</span>
                  </div>
                  <p style={{ whiteSpace: "pre-wrap" }}>{comment.body}</p>
                </div>
              ))
            )}
          </div>
        </article>

        <article className="exec-card" aria-labelledby="exec-deps">
          <div className="exec-row"><h3 id="exec-deps">Phụ thuộc Finish-to-Start</h3></div>
          {actions.includes("ADD_DEPENDENCY") && (
            <form className="exec-form" onSubmit={(e) => { e.preventDefault(); if (!dependencyId.trim()) { setError("Cần nhập mã công việc tiền nhiệm."); return; } void run("dependency", taskData.id, { predecessorTaskId: dependencyId.trim(), expectedVersion: taskData.version }, "Đã thêm phụ thuộc."); setDependencyId(""); }}>
              <label className="field">Mã công việc tiền nhiệm (UUID)
                <input required value={dependencyId} disabled={busy} onChange={(e) => setDependencyId(e.target.value)} />
              </label>
              <button className="button button-secondary" disabled={busy}>Thêm phụ thuộc</button>
            </form>
          )}
          <div className="exec-list">
            {dependencies.length === 0 ? (
              <p className="exec-caption">Chưa có cạnh phụ thuộc.</p>
            ) : (
              dependencies.map((edge) => (
                <div className="exec-item" key={edge.id}>
                  <p>
                    <strong>{summary.get(edge.predecessorTaskId) ?? edge.predecessorTaskId}</strong>
                    {" → "}
                    <strong>{summary.get(edge.successorTaskId) ?? edge.successorTaskId}</strong>
                  </p>
                  {actions.includes("REMOVE_DEPENDENCY") && (
                    <form className="exec-form" onSubmit={(e) => { e.preventDefault(); const reason = removeReasons[edge.id]?.trim() ?? ""; if (!reason) { setError("Cần nhập lý do gỡ phụ thuộc."); return; } void run("dependency-remove", edge.id, { reason }, "Đã gỡ phụ thuộc."); setRemoveReasons((prev) => ({ ...prev, [edge.id]: "" })); }}>
                      <label className="field">Lý do gỡ
                        <input value={removeReasons[edge.id] ?? ""} disabled={busy} onChange={(e) => setRemoveReasons((prev) => ({ ...prev, [edge.id]: e.target.value }))} />
                      </label>
                      <button className="button button-secondary" disabled={busy}>Gỡ phụ thuộc</button>
                    </form>
                  )}
                </div>
              ))
            )}
          </div>
        </article>

        <article className="exec-card" aria-labelledby="exec-effort">
          <div className="exec-row"><h3 id="exec-effort">Effort theo người thực hiện</h3></div>
          {taskData.responsibleUsers?.length ? (
            <div className="exec-list">
              {taskData.responsibleUsers.map((user) => {
                const assignment = assignments.find(
                  (item) => item.id === user.assignmentId && !item.endedAt && item.status === "ACCEPTED",
                );
                const draft = effortDrafts[user.assignmentId];
                const canAllocate = Boolean(assignment) && actions.includes("ALLOCATE_EFFORT");
                const canRemaining = Boolean(assignment) && actions.includes("UPDATE_REMAINING_EFFORT") &&
                  (isManager || assignment?.userId === currentUserId);
                if (!assignment || !draft) {
                  return (
                    <div className="exec-item" key={user.assignmentId}>
                      <strong>{user.displayName}</strong>
                      <p className="exec-caption">Ước lượng: {user.effortEstimateHours ?? "chưa khai"} · Còn lại: {user.remainingEffortHours ?? "chưa khai"}</p>
                    </div>
                  );
                }
                return (
                  <div className="exec-item" key={user.assignmentId}>
                    <strong>{user.displayName}</strong>
                    <div className="exec-effort" style={{ marginTop: 8 }}>
                      <label className="field">Ước lượng (giờ)
                        <input type="number" min={0} step="0.01" value={draft.estimate} disabled={busy || !canAllocate}
                          onChange={(e) => setEffortDrafts((prev) => ({ ...prev, [user.assignmentId]: { ...draft, estimate: e.target.value } }))} />
                      </label>
                      <label className="field">Còn lại (giờ)
                        <input type="number" min={0} step="0.01" value={draft.remaining} disabled={busy || !canRemaining}
                          onChange={(e) => setEffortDrafts((prev) => ({ ...prev, [user.assignmentId]: { ...draft, remaining: e.target.value } }))} />
                      </label>
                      <div className="exec-tags">
                        {canAllocate && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void saveEffort(assignment, "effort")}>Lưu ước lượng</button>}
                        {canRemaining && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void saveEffort(assignment, "remaining")}>Lưu còn lại</button>}
                      </div>
                    </div>
                    {canRemaining && isManager && assignment.userId !== currentUserId && (
                      <label className="field" style={{ marginTop: 8 }}>Lý do điều chỉnh (quản lý)
                        <input value={draft.reason} disabled={busy}
                          onChange={(e) => setEffortDrafts((prev) => ({ ...prev, [user.assignmentId]: { ...draft, reason: e.target.value } }))} />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="exec-caption">Chưa có người thực hiện đã nhận việc.</p>
          )}
        </article>
      </div>
    </section>
  );
}
