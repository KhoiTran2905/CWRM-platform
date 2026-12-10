"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Task } from "@/components/task/types";
import { collectComplete } from "@/lib/assignment/pagination";
import {
  listTaskAssignments,
  toAssignmentErrorInfo,
  type Assignment,
} from "@/lib/assignment";
import { readTaskResponse } from "@/lib/task/errors";
import { getTask } from "@/lib/task/client";
import { isAccessLoss } from "@/lib/assignment/access-loss";
import {
  withdrawalPayload,
  pendingWithdrawalMetadata,
  type PendingWithdrawal,
  type Withdrawal,
  type WithdrawalAction,
} from "@/lib/assignment/withdrawal";

type Selection = { action: WithdrawalAction; id: string; version: number };
const labels = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Đã từ chối",
  CANCELLED: "Đã hủy",
};
const actionLabels = {
  request: "Gửi yêu cầu xin rút",
  replacement: "Mời người thay thế",
  cancel: "Hủy yêu cầu xin rút",
  approve: "Duyệt xin rút",
  reject: "Từ chối xin rút",
};
const requiredAction: Record<WithdrawalAction, string> = {
  request: "REQUEST_WITHDRAWAL",
  replacement: "CREATE_REPLACEMENT",
  cancel: "CANCEL_WITHDRAWAL",
  approve: "APPROVE_WITHDRAWAL",
  reject: "REJECT_WITHDRAWAL",
};

export function WithdrawalPanel({
  task,
  workspaceId,
  currentUserId,
  isManager,
  members,
  roles,
  dataReady,
}: {
  task: Task;
  workspaceId: string;
  currentUserId: string;
  isManager: boolean;
  dataReady: boolean;
  members: Array<{ userId: string; displayName: string }>;
  roles: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [requests, setRequests] = useState<Withdrawal[]>([]);
  const [ownPending, setOwnPending] = useState<PendingWithdrawal | null>(null);
  const [accessLost, setAccessLost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [reason, setReason] = useState("");
  const [replacementUserId, setReplacementUserId] = useState("");
  const [role, setRole] = useState("inherit");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const sequence = useRef(0);
  const fetchLists = useCallback(
    async () =>
      Promise.all([
        collectComplete<Assignment>((page, pageSize) =>
          listTaskAssignments(task.id, { page, pageSize }),
        ),
        isManager
          ? collectComplete<Withdrawal>(async (page, pageSize) => {
              const res = await fetch(
                `/api/withdrawals/workspace/${workspaceId}?taskId=${task.id}&page=${page}&pageSize=${pageSize}`,
                { cache: "no-store" },
              );
              return readTaskResponse(res);
            })
          : Promise.resolve(null),
        getTask(task.id),
      ]),
    [isManager, task.id, workspaceId],
  );
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const [a, w, freshTask] = await fetchLists();
      if (seq !== sequence.current) return;
      setAssignments(a.items);
      setOwnPending(pendingWithdrawalMetadata(freshTask.myPendingWithdrawal));
      setAccessLost(false);
      if (w) setRequests(w.items);
      setLoadFailed(false);
    } catch (e) {
      if (seq !== sequence.current) return;
      setLoadFailed(true); setOwnPending(null);
      const info = toAssignmentErrorInfo(e); setError(info.message);
      if (isAccessLoss(info)) { setAccessLost(true); setAssignments([]); setRequests([]); setOwnPending(null); setSelection(null); }
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }, [fetchLists]);

  useEffect(() => {
    const seq = ++sequence.current;
    fetchLists()
      .then(([a, w, freshTask]) => {
        if (seq !== sequence.current) return;
        setAssignments(a.items);
        setOwnPending(pendingWithdrawalMetadata(freshTask.myPendingWithdrawal));
        setAccessLost(false);
        if (w) setRequests(w.items);
        setLoadFailed(false);
      })
      .catch((e) => {
        if (seq !== sequence.current) return;
        setLoadFailed(true); setOwnPending(null);
        const info = toAssignmentErrorInfo(e); setError(info.message);
      if (isAccessLoss(info)) { setAccessLost(true); setAssignments([]); setRequests([]); setOwnPending(null); setSelection(null); }
      })
      .finally(() => {
        if (seq === sequence.current) setLoading(false);
      });
    return () => {
      sequence.current += 1;
    };
  }, [fetchLists, task.version]);

  const actions: readonly string[] = task.availableActions ?? [];
  const accepted = assignments.filter(
    (a) => a.status === "ACCEPTED" && !a.endedAt,
  );
  const mine = accepted.find((a) => a.userId === currentUserId);
  const disabled = busy || refreshing || loading || loadFailed || !dataReady;
  const formDisabled =
    disabled ||
    Boolean(selection && !actions.includes(requiredAction[selection.action]));
  const names = new Map(members.map((m) => [m.userId, m.displayName]));
  function choose(action: WithdrawalAction, id: string, version: number) {
    setSelection({ action, id, version });
    setReason("");
    setRole("inherit");
    setReplacementUserId("");
    setError(null);
    setNotice(null);
  }
  async function submit() {
    if (!selection || formDisabled || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const input = {
        expectedVersion: selection.version,
        ...(["request", "replacement"].includes(selection.action)
          ? { reason }
          : {}),
        ...(["approve", "reject"].includes(selection.action) && reason.trim()
          ? { decisionReason: reason }
          : {}),
        ...(selection.action === "replacement"
          ? {
              replacementUserId,
              ...(role === "inherit"
                ? {}
                : { taskRoleId: role === "none" ? null : role }),
            }
          : {}),
      };
      const body = withdrawalPayload(selection.action, input);
      const res = await fetch(
        `/api/withdrawals/${selection.action}/${selection.id}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      await readTaskResponse<Withdrawal>(res);
      setOwnPending(null);
      setNotice(
        selection.action === "replacement"
          ? "Đã gửi lời mời thay thế. Người hiện tại tiếp tục thực hiện cho đến khi người mới chấp nhận."
          : selection.action === "request"
            ? "Đã gửi yêu cầu xin rút. Bạn vẫn tiếp tục thực hiện cho đến khi yêu cầu được duyệt."
            : "Đã xử lý yêu cầu xin rút.",
      );
      setSelection(null);
      await load();
      startRefresh(() => router.refresh());
    } catch (e) {
      const info = toAssignmentErrorInfo(e);
      setError(
        info.code === "RESPONSIBILITY_REQUIRED"
          ? "Đây là người thực hiện cuối cùng. Cần có người thay thế nhận việc trước khi duyệt xin rút."
          : info.message,
      );
      // A failed/stale mutation is never retried with a guessed version.
      if (info.status === 409) {
        setSelection(null);
        await load();
        startRefresh(() => router.refresh());
      }
      if (isAccessLoss(info)) {
        sequence.current += 1;
        setAccessLost(true);
        setRequests([]);
        setAssignments([]);
        setOwnPending(null);
        setSelection(null);
        setLoadFailed(true); setOwnPending(null);
        startRefresh(() => router.refresh());
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (accessLost) return <section className="panel withdrawal-panel" role="alert"><p>{error ?? "Bạn không còn quyền xem dữ liệu này."}</p><button className="button button-secondary" onClick={() => window.location.reload()}>Tải lại quyền truy cập</button></section>;
  if (
    !isManager &&
    !mine &&
    !actions.includes("REQUEST_WITHDRAWAL") &&
    !actions.includes("CANCEL_WITHDRAWAL")
  )
    return null;
  return (
    <section
      className="panel withdrawal-panel"
      aria-labelledby="withdrawal-heading"
    >
      <style jsx>{`
        .withdrawal-panel {
          margin-bottom: 20px;
          min-width: 0;
        }
        .withdrawal-row {
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 12px;
          margin-top: 10px;
          overflow-wrap: anywhere;
        }
        .withdrawal-form {
          display: grid;
          gap: 12px;
          margin-top: 14px;
          padding-top: 14px;
          border-top: 1px solid var(--border);
        }
        .withdrawal-form textarea {
          min-height: 80px;
          resize: vertical;
        }
        .withdrawal-meta {
          color: var(--muted);
          font-size: 13px;
        }
        .withdrawal-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 10px;
        }
        @media (max-width: 640px) {
          .withdrawal-actions .button {
            flex: 1 1 auto;
          }
        }
      `}</style>
      <div className="section-header">
        <div>
          <p className="eyebrow">THAY ĐỔI NGƯỜI THỰC HIỆN</p>
          <h2 id="withdrawal-heading">Xin rút và thay thế</h2>
        </div>
        <button
          className="button button-secondary"
          disabled={busy || refreshing}
          onClick={() => {
            setSelection(null);
            setError(null);
            void load();
            startRefresh(() => router.refresh());
          }}
        >
          Tải lại
        </button>
      </div>
      {error && (
        <div className="task-alert task-alert-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="task-alert task-alert-success" role="status">
          {notice}
        </div>
      )}
      {loading && <p role="status">Đang tải yêu cầu…</p>}
      {mine && actions.includes("REQUEST_WITHDRAWAL") && (
        <button
          className="button button-secondary"
          disabled={disabled}
          onClick={() => choose("request", mine.id, mine.version)}
        >
          Xin rút khỏi công việc
        </button>
      )}
      {actions.includes("CANCEL_WITHDRAWAL") && (
        <div className="withdrawal-row">
          <strong>Yêu cầu xin rút đang chờ duyệt</strong>
          <p className="withdrawal-meta">
            Bạn vẫn là người thực hiện cho đến khi yêu cầu được duyệt.
          </p>
          {ownPending ? (
            <button
              className="button button-secondary"
              disabled={disabled}
              onClick={() =>
                choose("cancel", ownPending.id, ownPending.version)
              }
            >
              Hủy yêu cầu xin rút
            </button>
          ) : (
            <p className="withdrawal-meta">
              Yêu cầu đã thay đổi. Tải lại để xem trạng thái mới nhất.
            </p>
          )}
        </div>
      )}
      {isManager && !loading && !loadFailed && (
        <>
          {requests.length === 0 && (
            <p className="withdrawal-meta">Chưa có yêu cầu xin rút.</p>
          )}
          {requests.map((w) => (
            <article className="withdrawal-row" key={w.id}>
              <strong>
                {w.requesterDisplayName} · {labels[w.status]}
              </strong>
              <p style={{ whiteSpace: "pre-wrap" }}>{w.reason}</p>
              {w.decisionReason && (
                <p className="withdrawal-meta">Phản hồi: {w.decisionReason}</p>
              )}
              {w.status === "PENDING" && (
                <div className="withdrawal-actions">
                  {actions.includes("APPROVE_WITHDRAWAL") && (
                    <button
                      className="button button-primary"
                      disabled={disabled}
                      onClick={() => choose("approve", w.id, w.version)}
                    >
                      Duyệt xin rút
                    </button>
                  )}
                  {actions.includes("REJECT_WITHDRAWAL") && (
                    <button
                      className="button button-secondary"
                      disabled={disabled}
                      onClick={() => choose("reject", w.id, w.version)}
                    >
                      Từ chối xin rút
                    </button>
                  )}
                  {!actions.includes("APPROVE_WITHDRAWAL") &&
                    accepted.length <= 1 && (
                      <p className="withdrawal-meta">
                        Cần người thay thế nhận việc trước khi duyệt người thực
                        hiện cuối cùng xin rút.
                      </p>
                    )}
                </div>
              )}
            </article>
          ))}
          {actions.includes("CREATE_REPLACEMENT") &&
            accepted.map((a) => {
              const hasReplacement = assignments.some(
                (r) =>
                  r.replacesAssignmentId === a.id &&
                  r.status === "PENDING_ACCEPTANCE" &&
                  !r.endedAt,
              );
              return (
                <div className="withdrawal-row" key={a.id}>
                  <strong>{names.get(a.userId) ?? "Người thực hiện"}</strong>
                  <div className="withdrawal-actions">
                    <button
                      className="button button-secondary"
                      disabled={disabled || hasReplacement}
                      onClick={() => choose("replacement", a.id, a.version)}
                    >
                      {hasReplacement
                        ? "Đã có lời mời thay thế đang chờ"
                        : "Chọn người thay thế"}
                    </button>
                  </div>
                </div>
              );
            })}
        </>
      )}
      {selection && (
        <form
          className="withdrawal-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h3>{actionLabels[selection.action]}</h3>
          {selection.action === "replacement" && (
            <>
              <label className="field">
                Người thay thế
                <select
                  aria-label="Người thay thế"
                  required
                  value={replacementUserId}
                  onChange={(e) => setReplacementUserId(e.target.value)}
                  disabled={disabled}
                >
                  <option value="">Chọn thành viên</option>
                  {members
                    .filter(
                      (m) =>
                        !assignments.some(
                          (a) =>
                            a.userId === m.userId &&
                            !a.endedAt &&
                            (a.status === "ACCEPTED" ||
                              a.status === "PENDING_ACCEPTANCE"),
                        ),
                    )
                    .map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.displayName}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                Vai trò của người thay thế
                <select
                  aria-label="Vai trò của người thay thế"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  disabled={disabled}
                >
                  <option value="inherit">
                    Giữ vai trò của người hiện tại
                  </option>
                  <option value="none">Không gán vai trò</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="withdrawal-meta">
                Lời mời thay thế không giữ thêm vị trí. Người hiện tại tiếp tục
                làm việc cho đến khi người mới chấp nhận.
              </p>
            </>
          )}
          {selection.action !== "cancel" && (
            <label className="field">
              {selection.action === "approve"
                ? "Phản hồi (không bắt buộc)"
                : "Lý do (bắt buộc)"}
              <textarea
                required={selection.action !== "approve"}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={disabled}
              />
              <span className="withdrawal-meta">
                {Array.from(reason.trim()).length}/10.000 ký tự
              </span>
            </label>
          )}
          <div className="withdrawal-actions">
            <button className="button button-primary" disabled={formDisabled}>
              {busy ? "Đang xử lý…" : "Xác nhận"}
            </button>
            <button
              className="button button-secondary"
              type="button"
              disabled={busy}
              onClick={() => setSelection(null)}
            >
              Đóng
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
