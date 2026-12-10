import type {
  Milestone,
  MilestoneCreateInput,
  MilestonePatchInput,
} from "@/lib/milestone/contract";
import {
  MILESTONE_DESCRIPTION_MAX,
  MILESTONE_NAME_MAX,
  MILESTONE_NAME_MIN,
} from "@/lib/milestone/contract";
import {
  toDateTimeLocalVn,
  toIsoFromDateTimeLocal,
} from "@/components/task/task-format";

export interface MilestoneFormInitialValues {
  syncKey: string;
  version: number;
  name: string;
  description: string;
  deadlineLocal: string;
  initialDescription: string;
  initialDeadlineIso: string;
}

export interface MilestoneFormValues {
  name: string;
  description: string;
  deadlineLocal: string;
}

export interface MilestonePatchFormValues extends MilestoneFormValues {
  version: number;
  initialDescription: string;
  initialDeadlineLocal?: string;
  initialDeadlineIso?: string;
}

export interface MilestonePayloadSuccess<T> {
  ok: true;
  input: T;
}

export interface MilestonePayloadFailure {
  ok: false;
  fields: Record<string, string[]>;
}

export type MilestonePayloadResult<T> =
  | MilestonePayloadSuccess<T>
  | MilestonePayloadFailure;

function characterLength(value: string): number {
  return Array.from(value).length;
}

function addError(
  fields: Record<string, string[]>,
  field: string,
  message: string,
): void {
  (fields[field] ??= []).push(message);
}

function hasErrors(fields: Record<string, string[]>): boolean {
  return Object.keys(fields).length > 0;
}

function readName(
  value: string,
  fields: Record<string, string[]>,
): string | undefined {
  const trimmed = value.trim();
  const length = characterLength(trimmed);
  if (length < MILESTONE_NAME_MIN) {
    addError(fields, "name", "Nhập tên milestone.");
    return undefined;
  }
  if (length > MILESTONE_NAME_MAX) {
    addError(
      fields,
      "name",
      `Tên milestone không được vượt quá ${MILESTONE_NAME_MAX} ký tự.`,
    );
    return undefined;
  }
  return trimmed;
}

function readDescription(
  value: string,
  fields: Record<string, string[]>,
): string {
  // Mô tả giữ nguyên khoảng trắng đầu/cuối và xuống dòng; chỉ kiểm tra độ dài.
  if (characterLength(value) > MILESTONE_DESCRIPTION_MAX) {
    addError(
      fields,
      "description",
      `Mô tả không được vượt quá ${MILESTONE_DESCRIPTION_MAX.toLocaleString("vi-VN")} ký tự.`,
    );
  }
  return value;
}

function readDeadline(
  value: string,
  fields: Record<string, string[]>,
): string | undefined {
  const iso = toIsoFromDateTimeLocal(value.trim());
  if (!iso) {
    addError(fields, "deadlineAt", "Chọn hạn hoàn thành hợp lệ.");
    return undefined;
  }
  return iso;
}

/**
 * Khóa đồng bộ của form: id + version. Dùng làm React `key` cho phần thân form
 * để buộc khởi tạo lại toàn bộ useState khi Server Component/client refetch trả
 * về một phiên bản Milestone mới (ví dụ mở lại form sau nhiều lần lưu mà không
 * F5). Cùng version thì key ổn định, nhờ đó bản nháp đang dở không bị xóa khi
 * form chỉ rerender bình thường.
 */
export function milestoneFormSyncKey(
  milestone?: Pick<Milestone, "id" | "version"> | null,
): string {
  return `${milestone?.id ?? "new"}:${milestone?.version ?? 0}`;
}

/**
 * Sinh toàn bộ giá trị khởi tạo cho form từ một snapshot Milestone. deadlineLocal
 * hiển thị theo GMT+7; initialDeadlineIso/initialDescription dùng để so sánh khi
 * dựng payload PATCH.
 */
export function createMilestoneFormInitialValues(
  milestone?: Milestone,
): MilestoneFormInitialValues {
  const description = milestone?.description ?? "";
  const deadlineLocal = toDateTimeLocalVn(milestone?.deadlineAt);

  return {
    syncKey: milestoneFormSyncKey(milestone),
    version: milestone?.version ?? 0,
    name: milestone?.name ?? "",
    description,
    deadlineLocal,
    initialDescription: description,
    initialDeadlineIso: milestone?.deadlineAt ?? "",
  };
}

/**
 * Payload POST /teams/{teamId}/milestones. Tên được trim trước khi validate và
 * gửi; mô tả không trim, chuỗi rỗng được bỏ khỏi payload (backend hiểu là không
 * có mô tả); deadlineLocal (GMT+7) đổi sang ISO UTC.
 */
export function buildMilestoneCreatePayload(
  values: MilestoneFormValues,
): MilestonePayloadResult<MilestoneCreateInput> {
  const fields: Record<string, string[]> = {};
  const name = readName(values.name, fields);
  const description = readDescription(values.description, fields);
  const deadlineAt = readDeadline(values.deadlineLocal, fields);

  if (hasErrors(fields) || name === undefined || deadlineAt === undefined) {
    return { ok: false, fields };
  }

  return {
    ok: true,
    input: {
      name,
      ...(description === "" ? {} : { description }),
      deadlineAt,
    },
  };
}

/**
 * Payload PATCH /milestones/{milestoneId}. `description` bị bỏ khỏi payload khi
 * không đổi so với snapshot ban đầu; khi người dùng xóa hết mô tả, gửi chuỗi
 * rỗng để backend xóa mô tả; khi sửa khác thì gửi nguyên văn (không trim).
 */
export function buildMilestonePatchPayload(
  values: MilestonePatchFormValues,
): MilestonePayloadResult<MilestonePatchInput> {
  const fields: Record<string, string[]> = {};
  const name = readName(values.name, fields);
  const description = readDescription(values.description, fields);
  const deadlineUnchanged =
    Boolean(values.initialDeadlineIso) &&
    values.initialDeadlineLocal !== undefined &&
    values.deadlineLocal.trim() === values.initialDeadlineLocal.trim();
  const deadlineAt = deadlineUnchanged
    ? values.initialDeadlineIso
    : readDeadline(values.deadlineLocal, fields);

  if (!Number.isSafeInteger(values.version) || values.version < 1) {
    addError(
      fields,
      "expectedVersion",
      "Không xác định được phiên bản hiện tại. Vui lòng tải lại dữ liệu.",
    );
  }

  if (hasErrors(fields) || name === undefined || deadlineAt === undefined) {
    return { ok: false, fields };
  }

  return {
    ok: true,
    input: {
      name,
      ...(description === values.initialDescription ? {} : { description }),
      deadlineAt,
      expectedVersion: values.version,
    },
  };
}
