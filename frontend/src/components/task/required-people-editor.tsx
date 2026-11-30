"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, AlertCircle, Loader2, Save, Users } from "lucide-react";
import {
  updateRequiredPeopleAction,
  type TaskFormState,
} from "@/components/task/actions";

const initialState: TaskFormState = { status: "idle" };

export function RequiredPeopleEditor({
  taskId,
  initialPeople,
  version,
  occupiedSlots,
}: {
  taskId: string;
  initialPeople: number;
  version: number;
  occupiedSlots?: number;
}) {
  const [people, setPeople] = useState(String(initialPeople));
  const actionWithId = updateRequiredPeopleAction.bind(null, taskId);
  const [state, formAction, pending] = useActionState(actionWithId, initialState);

  return (
    <div className="task-required-people-box" id="required-people">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <h3 style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Users size={16} />
            <span>Số lượng nhân sự cần thực hiện</span>
          </h3>
          <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "var(--text-2)" }}>
            Hiện tại cần <strong>{initialPeople}</strong> người
            {typeof occupiedSlots === "number"
              ? ` (${occupiedSlots} vị trí đã sử dụng hoặc đang giữ chỗ)`
              : ""}
            . Quản lý có thể điều chỉnh số lượng vị trí.
          </p>
        </div>
      </div>

      <form action={formAction} className="task-required-people-form">
        <input type="hidden" name="expectedVersion" value={version} />

        <label className="field" style={{ minWidth: 160 }}>
          <span>Số người cần mới</span>
          <input
            name="requiredPeople"
            type="number"
            min="1"
            step="1"
            value={people}
            onChange={(e) => setPeople(e.target.value)}
            disabled={pending}
            required
          />
        </label>

        <button
          type="submit"
          className="button button-primary"
          disabled={pending || Number(people) === initialPeople}
          style={{ minHeight: 38 }}
        >
          {pending ? <Loader2 size={15} className="task-spin" /> : <Save size={15} />}
          <span>{pending ? "Đang lưu…" : "Cập nhật số người"}</span>
        </button>
      </form>

      {state.status === "success" ? (
        <div className="task-alert task-alert-success" style={{ marginTop: 12, marginBottom: 0 }} role="status">
          <CheckCircle2 size={16} />
          <span>{state.message ?? "Đã cập nhật số người cần thành công."}</span>
        </div>
      ) : null}

      {state.status === "error" ? (
        <div className="task-alert task-alert-error" style={{ marginTop: 12, marginBottom: 0 }} role="alert">
          <AlertCircle size={16} />
          <div>
            <strong>Lỗi cập nhật</strong>
            <p>{state.message}</p>
          </div>
        </div>
      ) : null}

      {state.status === "conflict" ? (
        <div className="task-alert task-alert-warning" style={{ marginTop: 12, marginBottom: 0 }} role="alert">
          <AlertCircle size={16} />
          <div>
            <strong>Dữ liệu đã thay đổi</strong>
            <p>Công việc vừa được người khác cập nhật. Vui lòng tải lại trang để lấy dữ liệu mới nhất.</p>
            <button
              type="button"
              className="button button-secondary"
              style={{ marginTop: 6, minHeight: 28, fontSize: 11 }}
              onClick={() => window.location.reload()}
            >
              Tải lại trang
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
