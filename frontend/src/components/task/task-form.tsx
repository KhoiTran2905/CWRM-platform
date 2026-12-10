"use client";

import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Loader2,
  Plus,
  Save,
} from "lucide-react";
import {
  createTaskAction,
  updateTaskAction,
  type TaskFormState,
} from "@/components/task/actions";
import {
  assignmentModeLabel,
  deadlineTypeLabel,
  formatDateTimeVn,
  toIsoFromDateTimeLocal,
} from "@/components/task/task-format";
import {
  buildMilestoneSelectOptions,
  createTaskFormInitialValues,
  milestoneIdAfterTeamChange,
  taskFormSyncKey,
  unlistedSelectedIds,
} from "@/components/task/task-form-state";
import type {
  Task,
  TaskAssignmentMode,
  TaskDeadlineType,
  TaskFormOptions,
  TaskPriority,
} from "@/lib/task/types";

const initialState: TaskFormState = { status: "idle" };

const priorityOptions: Array<{ value: TaskPriority; label: string }> = [
  { value: "LOW", label: "Thấp" },
  { value: "MEDIUM", label: "Trung bình" },
  { value: "HIGH", label: "Cao" },
  { value: "CRITICAL", label: "Khẩn cấp" },
];

const deadlineTypeOptions: Array<{ value: TaskDeadlineType; label: string }> = [
  { value: "FLEXIBLE", label: "Linh hoạt" },
  { value: "FIXED", label: "Cố định" },
];

const assignmentModeOptions: Array<{ value: TaskAssignmentMode; label: string }> = [
  { value: "DIRECT", label: "Giao trực tiếp" },
  { value: "OPEN_WORK", label: "Nhận việc tự do" },
];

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

type TaskFormProps = {
  mode: "create" | "edit";
  options: TaskFormOptions;
  task?: Task;
  cancelHref: string;
};

/**
 * Vỏ ngoài chỉ chịu trách nhiệm gắn `key` theo id + version của Task. Khi dữ
 * liệu Task đổi phiên bản (sau khi lưu, hoặc bị người khác cập nhật), phần thân
 * form được mount lại từ đầu nên toàn bộ useState lấy đúng snapshot mới nhất.
 * Cùng một version thì key không đổi, nhờ đó bản nhập đang dở không bị xóa khi
 * form chỉ rerender bình thường.
 */
export function TaskForm(props: TaskFormProps) {
  return <TaskFormFields key={taskFormSyncKey(props.task)} {...props} />;
}

function TaskFormFields({ mode, options, task, cancelHref }: TaskFormProps) {
  const isEdit = mode === "edit" && task;
  const initial = createTaskFormInitialValues(task, options);

  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [teamId, setTeamId] = useState(initial.teamId);
  const [accountableUserId, setAccountableUserId] = useState(initial.accountableUserId);
  const [priority, setPriority] = useState<TaskPriority>(initial.priority);
  const [deadlineType, setDeadlineType] = useState<TaskDeadlineType>(initial.deadlineType);
  const [assignmentMode, setAssignmentMode] = useState<TaskAssignmentMode>(
    initial.assignmentMode,
  );
  const [deadlineLocal, setDeadlineLocal] = useState(initial.deadlineLocal);
  const initialDeadlineLocal = initial.initialDeadlineLocal;
  const initialDeadlineIso = initial.initialDeadlineIso;
  const [deadlineIso, setDeadlineIso] = useState(initial.initialDeadlineIso);
  const [effort, setEffort] = useState(initial.effort);
  const [requiredPeople, setRequiredPeople] = useState(initial.requiredPeople);
  const [roleIds, setRoleIds] = useState<string[]>(initial.roleIds);
  const [skillIds, setSkillIds] = useState<string[]>(initial.skillIds);
  const [milestoneId, setMilestoneId] = useState(initial.milestoneId);
  const initialDeadlineType = initial.initialDeadlineType;
  const [reason, setReason] = useState("");
  const [localFields, setLocalFields] = useState<Record<string, string[]>>({});

  const action: (
    previous: TaskFormState,
    formData: FormData,
  ) => Promise<TaskFormState> =
    isEdit && task ? updateTaskAction.bind(null, task.id) : createTaskAction;
  const [state, formAction, pending] = useActionState(action, initialState);

  const managers = options.accountableUsers.filter((item) => item.teamId === teamId);
  const teamMembersFailed = Boolean(teamId && options.failedTeamIds?.includes(teamId));
  const teamsUnavailable = Boolean(options.teamsFailed || options.teamsTruncated);
  const milestoneOptions = buildMilestoneSelectOptions({
    milestones: options.milestones,
    teamId,
    currentMilestoneId: isEdit ? milestoneId : "",
    currentMilestoneName: isEdit ? initial.milestoneName : null,
  });
  const currentMilestoneCompleted =
    milestoneOptions.find((option) => option.current)?.completed ?? false;
  const milestoneCatalogFailed = Boolean(
    teamId && options.milestoneFailedTeamIds?.includes(teamId),
  );
  const milestoneCatalogTruncated = Boolean(
    teamId && options.milestoneTruncatedTeamIds?.includes(teamId),
  );
  const fieldErrors = (name: string) => localFields[name] ?? state.fields?.[name];

  function clearLocal(name: string) {
    setLocalFields((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function changeTeam(nextTeamId: string) {
    setTeamId(nextTeamId);
    clearLocal("teamId");
    setMilestoneId((current) =>
      milestoneIdAfterTeamChange(teamId, nextTeamId, current),
    );
    clearLocal("milestoneId");
    const firstManager = options.accountableUsers.find(
      (item) => item.teamId === nextTeamId,
    );
    setAccountableUserId(firstManager?.userId ?? "");
    clearLocal("accountableUserId");
  }

  function changeDeadline(value: string) {
    setDeadlineLocal(value);
    if (isEdit && value && value === initialDeadlineLocal && initialDeadlineIso) {
      setDeadlineIso(initialDeadlineIso);
    } else {
      setDeadlineIso(value ? toIsoFromDateTimeLocal(value) : "");
    }
    clearLocal("deadlineAt");
  }

  function toggle(listValue: string[], setList: (next: string[]) => void, id: string) {
    setList(listValue.includes(id) ? listValue.filter((item) => item !== id) : [...listValue, id]);
  }

  function validate(): Record<string, string[]> {
    const next: Record<string, string[]> = {};
    if (!title.trim()) {
      next.title = ["Nhập tiêu đề công việc."];
    } else if (Array.from(title.trim()).length > 200) {
      next.title = ["Tiêu đề không được vượt quá 200 ký tự."];
    }
    if (!deadlineIso) {
      next.deadlineAt = ["Chọn hạn hoàn thành."];
    }
    if (!isEdit) {
      if (teamsUnavailable) {
        next.teamId = [
          options.teamsTruncated
            ? "Danh sách nhóm quá dài nên chưa thể tải đầy đủ. Không thể tạo công việc mới lúc này."
            : "Không thể tải danh sách nhóm phụ trách. Vui lòng thử tải lại trang.",
        ];
      } else if (!teamId) {
        next.teamId = ["Chọn nhóm phụ trách."];
      }
      if (teamMembersFailed) {
        next.accountableUserId = [
          "Không thể tải danh sách thành viên của nhóm để chọn người phê duyệt.",
        ];
      } else if (!teamsUnavailable && !accountableUserId) {
        next.accountableUserId = ["Chọn người phê duyệt (A)."];
      }
      if (!/^\d+$/.test(requiredPeople) || Number(requiredPeople) < 1) {
        next.requiredPeople = ["Số người cần phải là số nguyên từ 1 trở lên."];
      }
    }
    if (Array.from(description).length > 10000) {
      next.description = ["Mô tả không được vượt quá 10.000 ký tự."];
    }
    if (effort && !/^\d+(\.\d{1,2})?$/.test(effort)) {
      next.effortEstimateHours = [
        "Ước lượng phải là số không âm, tối đa 2 chữ số thập phân.",
      ];
    }
    // Yêu cầu lý do khi: (1) đổi loại hạn (cả hai chiều FLEXIBLE↔FIXED),
    // hoặc (2) đổi thời điểm hạn khi loại hạn là FIXED (cả trước và sau khi đổi).
    // Không yêu cầu: hạn thực tế không đổi, hoặc chỉ đổi thời điểm của hạn FLEXIBLE.
    if (isEdit && task) {
      const typeChanged = deadlineType !== initialDeadlineType;
      const timeChanged = deadlineIso !== initialDeadlineIso;
      const needsReason =
        typeChanged || (timeChanged && (initialDeadlineType === "FIXED" || deadlineType === "FIXED"));
      const trimmedReason = reason.trim();
      if (needsReason && !trimmedReason) {
        next.reason = ["Nhập lý do khi đổi loại hạn hoặc đổi thời điểm hạn Cố định."];
      } else if (trimmedReason && Array.from(trimmedReason).length > 2000) {
        next.reason = [
          "Lý do không được vượt quá 2.000 ký tự (không tính khoảng trắng đầu và cuối).",
        ];
      }
    }
    return next;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const next = validate();
    setLocalFields(next);
    if (Object.keys(next).length > 0) {
      event.preventDefault();
    }
  }

  return (
    <form className="panel task-form" action={formAction} onSubmit={handleSubmit} noValidate>
      {state.status === "error" ? (
        <div className="task-alert task-alert-error" role="alert">
          <AlertCircle size={17} />
          <div>
            <strong>Không thể lưu công việc</strong>
            <p>{state.message}</p>
          </div>
        </div>
      ) : null}

      {state.status === "conflict" ? (
        <div className="task-alert task-alert-warning" role="alert">
          <AlertCircle size={17} />
          <div>
            <strong>Dữ liệu đã thay đổi</strong>
            <p>
              {state.message}
              {state.currentVersion ? ` Phiên bản hiện tại: ${state.currentVersion}.` : ""}
            </p>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => window.location.reload()}
            >
              Tải lại trang
            </button>
          </div>
        </div>
      ) : null}

      {!isEdit ? (
        <div className="task-alert task-alert-info" role="status">
          <Info size={17} />
          <div>
            <strong>Công việc mới bắt đầu ở trạng thái Chờ thực hiện</strong>
            <p>
              Tiến độ ban đầu là 0%. Chọn nhóm, người phê duyệt (A) và hình thức nhận việc;
              việc phân công người thực hiện được xử lý sau khi tạo công việc.
            </p>
          </div>
        </div>
      ) : null}

      <div className="task-form-section">
        <div className="task-form-section-heading">
          <span className="step-number">1</span>
          <div>
            <h2>Thông tin cốt lõi</h2>
            <p>Tiêu đề, nhóm phụ trách, người phê duyệt và hạn hoàn thành.</p>
          </div>
        </div>

        <div className="form-grid">
          <label className="field field-wide">
            Tiêu đề công việc
            <input
              name="title"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                clearLocal("title");
              }}
              placeholder="Ví dụ: Thiết kế banner quảng bá chiến dịch Q4"
              aria-invalid={Boolean(fieldErrors("title"))}
              disabled={pending}
              required
            />
            <FieldErrors messages={fieldErrors("title")} />
          </label>

          {task ? (
            <div className="task-readonly-field">
              <span>Nhóm phụ trách</span>
              <strong>{task.teamName}</strong>
              <small>Không thể đổi nhóm sau khi tạo task.</small>
            </div>
          ) : (
            <label className="field">
              Nhóm phụ trách
              <select
                name="teamId"
                value={teamId}
                onChange={(event) => changeTeam(event.target.value)}
                aria-invalid={Boolean(fieldErrors("teamId") || teamsUnavailable)}
                disabled={pending || teamsUnavailable}
                required
              >
                <option value="">
                  {teamsUnavailable ? "Không tải được đầy đủ danh sách nhóm" : "Chọn nhóm"}
                </option>
                {options.teams.map((team) => (
                  <option value={team.id} key={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
              <FieldErrors messages={fieldErrors("teamId")} />
              {teamsUnavailable ? (
                <p className="field-hint-error">
                  {options.teamsTruncated
                    ? "Danh sách nhóm quá dài nên không thể tải đầy đủ. Không thể tạo công việc mới lúc này."
                    : "Không thể tải danh sách nhóm phụ trách từ hệ thống. Vui lòng thử tải lại trang."}
                </p>
              ) : null}
            </label>
          )}

          {task ? (
            <div className="task-readonly-field">
              <span>Người phê duyệt (A)</span>
              <strong>{task.accountableUser.displayName}</strong>
              <small>Chuyển A dùng thao tác riêng ngoài phạm vi màn hình này.</small>
            </div>
          ) : (
            <label className="field">
              Người phê duyệt (A - Accountable)
              <select
                name="accountableUserId"
                value={accountableUserId}
                onChange={(event) => {
                  setAccountableUserId(event.target.value);
                  clearLocal("accountableUserId");
                }}
                aria-invalid={Boolean(fieldErrors("accountableUserId"))}
                disabled={pending || !teamId || teamMembersFailed || managers.length === 0}
                required
              >
                <option value="">
                  {!teamId
                    ? "Chọn nhóm phụ trách trước"
                    : teamMembersFailed
                      ? "Không tải được danh sách Manager của nhóm"
                      : managers.length
                        ? "Chọn người phê duyệt"
                        : "Nhóm chưa có Manager đang hoạt động"}
                </option>
                {managers.map((manager) => (
                  <option value={manager.userId} key={`${manager.teamId}-${manager.userId}`}>
                    {manager.displayName}
                  </option>
                ))}
              </select>
              <FieldErrors messages={fieldErrors("accountableUserId")} />
              {teamMembersFailed ? (
                <p className="field-hint-error">
                  Không thể tải danh sách thành viên của nhóm để xác định người phê duyệt (A). Vui lòng thử tải lại trang.
                </p>
              ) : teamId && managers.length === 0 ? (
                <p className="field-hint-error">
                  Nhóm này chưa có Manager đang hoạt động để chọn làm người phê duyệt.
                </p>
              ) : (
                <span className="field-hint">
                  Người phê duyệt phải là Manager đang hoạt động trong workspace và trong nhóm phụ trách.
                </span>
              )}
            </label>
          )}

          <label className="field">
            Milestone (không bắt buộc)
            <input type="hidden" name="milestoneId" value={milestoneId} />
            {isEdit ? (
              <input
                type="hidden"
                name="initialMilestoneId"
                value={initial.milestoneId}
              />
            ) : null}
            <select
              value={milestoneId}
              onChange={(event) => {
                setMilestoneId(event.target.value);
                clearLocal("milestoneId");
              }}
              aria-invalid={Boolean(fieldErrors("milestoneId"))}
              disabled={
                pending ||
                (isEdit && currentMilestoneCompleted) ||
                (!isEdit && (!teamId || teamsUnavailable))
              }
            >
              <option value="">Không gắn milestone</option>
              {milestoneOptions.map((option) => (
                <option
                  value={option.value}
                  key={option.value}
                  disabled={option.disabled && !option.current}
                >
                  {option.label}
                  {option.completed ? " (đã hoàn thành)" : ""}
                </option>
              ))}
            </select>
            <FieldErrors messages={fieldErrors("milestoneId")} />
            {milestoneCatalogFailed ? (
              <p className="field-hint-error">
                Không thể tải danh sách milestone của nhóm.
                {milestoneId
                  ? ` Đang giữ nguyên milestone hiện tại${
                      initial.milestoneName ? `: ${initial.milestoneName}` : ""
                    }.`
                  : ""}
              </p>
            ) : milestoneCatalogTruncated ? (
              <p className="field-hint-error">
                Danh sách milestone quá dài nên mới tải một phần.
                {milestoneId
                  ? " Đang giữ nguyên milestone hiện tại nếu không có trong danh sách."
                  : " Một số milestone có thể chưa hiển thị."}
              </p>
            ) : null}
            {currentMilestoneCompleted ? (
              <p className="field-hint-error">
                Milestone hiện tại đã hoàn thành nên không thể thêm, gỡ hoặc chuyển
                công việc. Không thể đổi milestone cho công việc này.
              </p>
            ) : null}
            {!milestoneCatalogFailed &&
            !milestoneCatalogTruncated &&
            !currentMilestoneCompleted ? (
              <span className="field-hint">
                {teamId
                  ? "Chỉ hiển thị milestone thuộc nhóm đang chọn."
                  : "Chọn nhóm phụ trách trước để xem milestone."}
              </span>
            ) : null}
          </label>

          <label className="field">
            Hạn hoàn thành (GMT+7)
            <input
              type="datetime-local"
              value={deadlineLocal}
              onChange={(event) => changeDeadline(event.target.value)}
              aria-invalid={Boolean(fieldErrors("deadlineAt"))}
              disabled={pending}
              required
            />
            <input type="hidden" name="deadlineAt" value={deadlineIso} />
            {isEdit ? <input type="hidden" name="initialDeadlineAt" value={initialDeadlineIso} /> : null}
            <FieldErrors messages={fieldErrors("deadlineAt")} />
            <span className="field-hint">
              {deadlineIso
                ? `Đã chọn: ${formatDateTimeVn(deadlineIso)}`
                : "Chọn ngày và giờ theo giờ Việt Nam."}
            </span>
          </label>

          <label className="field">
            Loại hạn
            <select
              name="deadlineType"
              value={deadlineType}
              onChange={(event) => {
                setDeadlineType(event.target.value as TaskDeadlineType);
                clearLocal("deadlineType");
              }}
              aria-invalid={Boolean(fieldErrors("deadlineType"))}
              disabled={pending}
            >
              {deadlineTypeOptions.map((option) => (
                <option value={option.value} key={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldErrors messages={fieldErrors("deadlineType")} />
          </label>

          <label className="field">
            Mức độ ưu tiên
            <select
              name="priority"
              value={priority}
              onChange={(event) => {
                setPriority(event.target.value as TaskPriority);
                clearLocal("priority");
              }}
              aria-invalid={Boolean(fieldErrors("priority"))}
              disabled={pending}
            >
              {priorityOptions.map((option) => (
                <option value={option.value} key={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <FieldErrors messages={fieldErrors("priority")} />
          </label>

          <label className="field">
            Ước lượng thời gian (giờ)
            <input
              name="effortEstimateHours"
              type="number"
              min="0"
              max="999999.99"
              step="0.01"
              value={effort}
              onChange={(event) => {
                setEffort(event.target.value);
                clearLocal("effortEstimateHours");
              }}
              placeholder="Ví dụ: 8"
              aria-invalid={Boolean(fieldErrors("effortEstimateHours"))}
              disabled={pending}
            />
            <FieldErrors messages={fieldErrors("effortEstimateHours")} />
          </label>

          {task ? (
            <div className="task-readonly-field">
              <span>Hình thức nhận việc</span>
              <strong>{assignmentModeLabel(task.assignmentMode)}</strong>
              <small>Không thể đổi hình thức sau khi tạo task.</small>
            </div>
          ) : (
            <label className="field">
              Hình thức nhận việc
              <select
                name="assignmentMode"
                value={assignmentMode}
                onChange={(event) => {
                  setAssignmentMode(event.target.value as TaskAssignmentMode);
                  clearLocal("assignmentMode");
                }}
                aria-invalid={Boolean(fieldErrors("assignmentMode"))}
                disabled={pending}
              >
                {assignmentModeOptions.map((option) => (
                  <option value={option.value} key={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <FieldErrors messages={fieldErrors("assignmentMode")} />
            </label>
          )}

          {task ? (
            <div className="task-readonly-field">
              <span>Số người cần</span>
              <strong>{task.requiredPeople} người</strong>
              <small>
                Đổi số người cần tại{" "}
                <Link className="text-link" href={`${cancelHref}#required-people`}>
                  trang chi tiết công việc
                </Link>
                .
              </small>
            </div>
          ) : (
            <label className="field">
              Số người cần
              <input
                name="requiredPeople"
                type="number"
                min="1"
                step="1"
                value={requiredPeople}
                onChange={(event) => {
                  setRequiredPeople(event.target.value);
                  clearLocal("requiredPeople");
                }}
                aria-invalid={Boolean(fieldErrors("requiredPeople"))}
                disabled={pending}
                required
              />
              <FieldErrors messages={fieldErrors("requiredPeople")} />
            </label>
          )}

          <label className="field field-wide">
            Mô tả công việc
            <input type="hidden" name="descriptionJson" value={JSON.stringify(description)} />
            <textarea
              name="description"
              rows={4}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                clearLocal("description");
              }}
              aria-invalid={Boolean(fieldErrors("description"))}
              placeholder="Mô tả kết quả đầu ra cần đạt để người phê duyệt (A) nghiệm thu."
              disabled={pending}
            />
            <FieldErrors messages={fieldErrors("description")} />
            <span className="field-hint">Mô tả tối đa 10.000 ký tự.</span>
          </label>
        </div>
      </div>

      <div className="divider" />

      <div className="task-form-section">
        <div className="task-form-section-heading">
          <span className="step-number">2</span>
          <div>
            <h2>Yêu cầu chuyên môn</h2>
            <p>Vai trò chuyên môn và kỹ năng giúp đánh giá mức phù hợp với công việc.</p>
          </div>
        </div>

        <div className="task-checkbox-columns">
          {(() => {
            const preservedRoleIds = unlistedSelectedIds(roleIds, options.roles);
            const preservedSkillIds = unlistedSelectedIds(skillIds, options.skills);
            return (
              <>
                <fieldset className="task-checkbox-group">
                  <legend>Role yêu cầu</legend>
                  {preservedRoleIds.map((id) => (
                    <input key={`preserved-role-${id}`} type="hidden" name="requiredRoleIds" value={id} />
                  ))}
                  {options.rolesFailed ? (
                    <p className="field-hint-error">
                      Không thể tải danh mục Role từ hệ thống.
                      {preservedRoleIds.length > 0
                        ? ` Đang giữ nguyên ${preservedRoleIds.length} Role đã lưu trên công việc này.`
                        : ""}
                    </p>
                  ) : options.roles.length === 0 ? (
                    <p className="helper-note">Workspace chưa có role nào.</p>
                  ) : (
                    <div className="task-checkbox-grid">
                      {options.roles.map((role) => (
                        <label className="task-checkbox-item" key={role.id}>
                          <input
                            type="checkbox"
                            name="requiredRoleIds"
                            value={role.id}
                            checked={roleIds.includes(role.id)}
                            onChange={() => toggle(roleIds, setRoleIds, role.id)}
                            disabled={pending}
                          />
                          <span>{role.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  {!options.rolesFailed && (options.rolesTruncated || preservedRoleIds.length > 0) ? (
                    <p className="helper-note">
                      {options.rolesTruncated
                        ? "Danh mục Role quá dài nên mới tải một phần."
                        : ""}{" "}
                      {preservedRoleIds.length > 0
                        ? `Đang giữ nguyên ${preservedRoleIds.length} Role đã lưu ngoài danh sách hiển thị.`
                        : ""}
                    </p>
                  ) : null}
                  <FieldErrors messages={fieldErrors("requiredRoleIds")} />
                </fieldset>

                <fieldset className="task-checkbox-group">
                  <legend>Skill yêu cầu</legend>
                  {preservedSkillIds.map((id) => (
                    <input key={`preserved-skill-${id}`} type="hidden" name="requiredSkillIds" value={id} />
                  ))}
                  {options.skillsFailed ? (
                    <p className="field-hint-error">
                      Không thể tải danh mục Skill từ hệ thống.
                      {preservedSkillIds.length > 0
                        ? ` Đang giữ nguyên ${preservedSkillIds.length} Skill đã lưu trên công việc này.`
                        : ""}
                    </p>
                  ) : options.skills.length === 0 ? (
                    <p className="helper-note">Workspace chưa có skill nào.</p>
                  ) : (
                    <div className="task-checkbox-grid">
                      {options.skills.map((skill) => (
                        <label className="task-checkbox-item" key={skill.id}>
                          <input
                            type="checkbox"
                            name="requiredSkillIds"
                            value={skill.id}
                            checked={skillIds.includes(skill.id)}
                            onChange={() => toggle(skillIds, setSkillIds, skill.id)}
                            disabled={pending}
                          />
                          <span>{skill.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  {!options.skillsFailed && (options.skillsTruncated || preservedSkillIds.length > 0) ? (
                    <p className="helper-note">
                      {options.skillsTruncated
                        ? "Danh mục Skill quá dài nên mới tải một phần."
                        : ""}{" "}
                      {preservedSkillIds.length > 0
                        ? `Đang giữ nguyên ${preservedSkillIds.length} Skill đã lưu ngoài danh sách hiển thị.`
                        : ""}
                    </p>
                  ) : null}
                  <FieldErrors messages={fieldErrors("requiredSkillIds")} />
                </fieldset>
              </>
            );
          })()}
        </div>
      </div>

      {task ? (
        <>
          <input type="hidden" name="expectedVersion" value={task.version} />
          {(() => {
            const typeChanged = deadlineType !== initialDeadlineType;
            const timeChanged = deadlineIso !== initialDeadlineIso;
            const needsReason =
              typeChanged || (timeChanged && (initialDeadlineType === "FIXED" || deadlineType === "FIXED"));
            if (!needsReason && !reason && !fieldErrors("reason")) return null;
            const hintParts: string[] = [];
            if (typeChanged) {
              hintParts.push(
                `Đang đổi loại hạn từ ${deadlineTypeLabel(initialDeadlineType as TaskDeadlineType)} sang ${deadlineTypeLabel(deadlineType)}.`,
              );
            }
            if (timeChanged && !typeChanged) {
              hintParts.push(`Đang đổi thời điểm hạn ${deadlineTypeLabel(deadlineType)}.`);
            }
            if (!needsReason) {
              hintParts.push("Không cần lý do vì không có thay đổi yêu cầu giải trình.");
            }
            return (
              <>
                <div className="divider" />
                <div className="task-form-section">
                  <div className="task-form-section-heading">
                    <span className="step-number">3</span>
                    <div>
                      <h2>Lý do điều chỉnh thời hạn</h2>
                      <p>
                        Bắt buộc khi đổi loại hạn (Linh hoạt ↔ Cố định) hoặc đổi thời điểm của hạn Cố định.
                        Không cần nhập nếu chỉ đổi thời điểm hạn Linh hoạt hoặc không đổi hạn.
                      </p>
                    </div>
                  </div>
                  <label className="field">
                    Lý do điều chỉnh{needsReason ? " (bắt buộc)" : " (không bắt buộc lần này)"}
                    <input type="hidden" name="reasonJson" value={JSON.stringify(reason)} />
                    <textarea
                      name="reason"
                      rows={3}
                      value={reason}
                      onChange={(event) => {
                        setReason(event.target.value);
                        clearLocal("reason");
                      }}
                      aria-invalid={Boolean(fieldErrors("reason"))}
                      placeholder="Ghi rõ lý do điều chỉnh hạn hoàn thành hoặc loại hạn."
                      disabled={pending}
                    />
                    <FieldErrors messages={fieldErrors("reason")} />
                    <span className="field-hint">
                      {hintParts.join(" ") || "Chưa có thay đổi hạn nào cần giải trình."} Lý do tối đa 2.000 ký tự, không tính khoảng trắng đầu và cuối.
                    </span>
                  </label>
                </div>
              </>
            );
          })()}
        </>
      ) : null}

      <div className="task-form-footer">
        <div className="task-form-footer-note">
          {pending ? (
            <>
              <Loader2 size={15} className="task-spin" />
              <span>Đang lưu công việc…</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={15} />
              <span>Kiểm tra kỹ thông tin trước khi lưu.</span>
            </>
          )}
        </div>
        <div className="button-row">
          <Link className="button button-secondary" href={cancelHref}>
            <ArrowLeft size={15} />
            <span>Hủy</span>
          </Link>
          <button
            className="button button-primary"
            type="submit"
            disabled={pending || (!isEdit && (teamsUnavailable || teamMembersFailed))}
          >
            {pending ? <Loader2 size={15} className="task-spin" /> : isEdit ? <Save size={15} /> : <Plus size={15} />}
            <span>{isEdit ? "Lưu thay đổi" : "Tạo công việc"}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
