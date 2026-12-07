"use client";

import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Save,
} from "lucide-react";
import type { Milestone } from "@/lib/milestone/contract";
import {
  createMilestone,
  updateMilestone,
} from "@/lib/milestone/client";
import {
  toMilestoneErrorInfo,
  type MilestoneErrorInfo,
} from "@/lib/milestone/errors";
import {
  formatDateTimeVn,
  toIsoFromDateTimeLocal,
} from "@/components/task/task-format";
import {
  buildMilestoneCreatePayload,
  buildMilestonePatchPayload,
  createMilestoneFormInitialValues,
  milestoneFormSyncKey,
} from "./milestone-form-state";

export interface MilestoneFormProps {
  mode: "create" | "edit";
  teamId: string;
  milestone?: Milestone;
  onSaved: (
    milestone: Milestone,
    mode: "create" | "edit",
  ) => void | Promise<void>;
  onCancel: () => void;
  onReload: () => void | Promise<void>;
}

function FieldErrors({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return (
    <>
      {messages.map((message) => (
        <p className="field-hint-error" key={message}>
          {message}
        </p>
      ))}
    </>
  );
}

/**
 * Vỏ ngoài chỉ gắn `key` theo id + version của Milestone. Khi dữ liệu Milestone
 * đổi phiên bản (sau khi lưu hoặc bị người khác cập nhật), phần thân form được
 * mount lại từ đầu nên toàn bộ useState lấy đúng snapshot mới nhất, kể cả khi
 * mở lại form nhiều lần mà không F5. Cùng version thì key ổn định, không xóa bản
 * nháp đang dở khi form chỉ rerender bình thường.
 */
export function MilestoneForm(props: MilestoneFormProps) {
  return (
    <MilestoneFormFields
      key={milestoneFormSyncKey(props.milestone)}
      {...props}
    />
  );
}

function MilestoneFormFields({
  mode,
  teamId,
  milestone,
  onSaved,
  onCancel,
  onReload,
}: MilestoneFormProps) {
  const isEdit = mode === "edit" && Boolean(milestone);
  const initial = createMilestoneFormInitialValues(milestone);

  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [deadlineLocal, setDeadlineLocal] = useState(initial.deadlineLocal);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<MilestoneErrorInfo | null>(null);
  const [conflict, setConflict] = useState<MilestoneErrorInfo | null>(null);
  const [pending, setPending] = useState(false);
  const [reloading, setReloading] = useState(false);

  const deadlinePreview = toIsoFromDateTimeLocal(deadlineLocal.trim());

  function clearField(field: string) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function handleError(cause: unknown) {
    const info = toMilestoneErrorInfo(cause);
    if (info.code === "VERSION_CONFLICT" || info.status === 409) {
      setConflict(info);
      return;
    }
    setError(info);
    if (Object.keys(info.fields).length > 0) {
      setFieldErrors(info.fields);
    }
  }

  async function handleReload() {
    if (reloading) return;
    setReloading(true);
    try {
      await onReload();
      onCancel();
    } finally {
      setReloading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setError(null);
    setConflict(null);

    if (isEdit && milestone) {
      const prepared = buildMilestonePatchPayload({
        name,
        description,
        deadlineLocal,
        version: milestone.version,
        initialDescription: initial.initialDescription,
        initialDeadlineLocal: initial.deadlineLocal,
        initialDeadlineIso: initial.initialDeadlineIso,
      });
      if (!prepared.ok) {
        setFieldErrors(prepared.fields);
        return;
      }
      setFieldErrors({});
      setPending(true);
      try {
        const updated = await updateMilestone(milestone.id, prepared.input);
        await onSaved(updated, "edit");
      } catch (cause) {
        handleError(cause);
      } finally {
        setPending(false);
      }
      return;
    }

    const prepared = buildMilestoneCreatePayload({
      name,
      description,
      deadlineLocal,
    });
    if (!prepared.ok) {
      setFieldErrors(prepared.fields);
      return;
    }
    setFieldErrors({});
    setPending(true);
    try {
      const created = await createMilestone(teamId, prepared.input);
      await onSaved(created, "create");
    } catch (cause) {
      handleError(cause);
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="panel task-form"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={pending}
    >
      <div className="section-header" style={{ marginBottom: 16 }}>
        <div>
          <p className="eyebrow">
            {isEdit ? "CHỈNH SỬA MILESTONE" : "MILESTONE MỚI"}
          </p>
          <h2>{isEdit ? `Chỉnh sửa: ${milestone?.name ?? ""}` : "Tạo milestone"}</h2>
        </div>
      </div>

      {error ? (
        <div className="task-alert task-alert-error" role="alert">
          <AlertCircle size={17} />
          <div>
            <strong>Không thể lưu milestone</strong>
            <p>{error.message}</p>
          </div>
        </div>
      ) : null}

      {conflict ? (
        <div className="task-alert task-alert-warning" role="alert">
          <AlertCircle size={17} />
          <div>
            <strong>Dữ liệu đã thay đổi</strong>
            <p>
              Dữ liệu đã được người khác cập nhật trước đó. Hãy tải lại dữ liệu
              để xem phiên bản mới nhất rồi thực hiện lại thao tác.
            </p>
            <div className="button-row" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => void handleReload()}
                disabled={reloading}
              >
                {reloading ? (
                  <Loader2 size={15} className="task-spin" />
                ) : (
                  <RefreshCw size={15} />
                )}
                <span>{reloading ? "Đang tải lại…" : "Tải lại dữ liệu"}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="form-grid">
        <label className="field field-wide">
          Tên milestone
          <input
            name="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearField("name");
            }}
            placeholder="Ví dụ: Phát hành phiên bản 1.0"
            aria-invalid={Boolean(fieldErrors.name)}
            disabled={pending}
            required
          />
          <FieldErrors messages={fieldErrors.name} />
          <span className="field-hint">Tối đa 160 ký tự sau khi bỏ khoảng trắng đầu và cuối.</span>
        </label>

        <label className="field field-wide">
          Mô tả
          <textarea
            name="description"
            rows={4}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              clearField("description");
            }}
            placeholder="Mô tả phạm vi, kết quả cần đạt của milestone (không bắt buộc)."
            aria-invalid={Boolean(fieldErrors.description)}
            disabled={pending}
          />
          <FieldErrors messages={fieldErrors.description} />
          <span className="field-hint">
            Tối đa 10.000 ký tự. Nội dung được giữ nguyên khoảng trắng đầu/cuối và xuống dòng.
          </span>
        </label>

        <label className="field">
          Hạn hoàn thành (GMT+7)
          <input
            type="datetime-local"
            name="deadlineLocal"
            value={deadlineLocal}
            onChange={(event) => {
              setDeadlineLocal(event.target.value);
              clearField("deadlineAt");
            }}
            aria-invalid={Boolean(fieldErrors.deadlineAt)}
            disabled={pending}
            required
          />
          <FieldErrors messages={fieldErrors.deadlineAt} />
          <span className="field-hint">
            {deadlinePreview
              ? `Đã chọn: ${formatDateTimeVn(deadlinePreview)}`
              : "Chọn ngày và giờ theo giờ Việt Nam."}
          </span>
        </label>
      </div>

      <div className="task-form-footer">
        <div className="task-form-footer-note">
          {pending ? (
            <>
              <Loader2 size={15} className="task-spin" />
              <span>Đang lưu milestone…</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={15} />
              <span>Kiểm tra kỹ thông tin trước khi lưu.</span>
            </>
          )}
        </div>
        <div className="button-row">
          <button
            type="button"
            className="button button-secondary"
            onClick={onCancel}
            disabled={pending}
          >
            Hủy
          </button>
          <button
            type="submit"
            className="button button-primary"
            disabled={pending}
          >
            {pending ? (
              <Loader2 size={15} className="task-spin" />
            ) : isEdit ? (
              <Save size={15} />
            ) : (
              <Plus size={15} />
            )}
            <span>{isEdit ? "Lưu thay đổi" : "Tạo milestone"}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
