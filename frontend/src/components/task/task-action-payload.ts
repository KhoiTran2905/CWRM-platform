import type {
  TaskAssignmentMode,
  TaskCreateInput,
  TaskDeadlineType,
  TaskPriority,
  TaskUpdateInput,
} from "@/lib/task/types";

export const DESCRIPTION_MAX_UNICODE = 10000;
export const REASON_MAX_UNICODE = 2000;

const PRIORITIES = new Set(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
const ASSIGNMENT_MODES = new Set(["DIRECT", "OPEN_WORK"]);
const DEADLINE_TYPES = new Set(["FIXED", "FLEXIBLE"]);

export function unicodeLength(value: string): number {
  return Array.from(value).length;
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function rawString(
  formData: FormData,
  name: string,
  fields: Record<string, string[]>,
): string | undefined {
  // HTML multipart normalizes textarea newlines to CRLF. The form also sends
  // a JSON string so we can validate and forward the exact React state,
  // including existing CRLF content when only another field was edited.
  const encodedName = `${name}Json`;
  if (formData.has(encodedName)) {
    const encoded = formData.get(encodedName);
    if (typeof encoded === "string") {
      try {
        const decoded: unknown = JSON.parse(encoded);
        if (typeof decoded === "string") return decoded;
      } catch {
        // Reject a malformed envelope instead of falling back to changed text.
      }
    }
    addField(fields, name, "Nội dung không hợp lệ. Vui lòng tải lại biểu mẫu.");
    return undefined;
  }
  if (!formData.has(name)) return undefined;
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function list(formData: FormData, name: string): string[] {
  return formData
    .getAll(name)
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
}

function positiveInt(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

function effortValue(value: string): number | null | undefined {
  if (!value) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999999.99) return undefined;
  return parsed;
}

function addField(
  fields: Record<string, string[]>,
  name: string,
  message: string,
): void {
  fields[name] = [...(fields[name] ?? []), message];
}

function parseTitle(formData: FormData, fields: Record<string, string[]>): string {
  const title = text(formData, "title");
  if (!title) {
    addField(fields, "title", "Nhập tiêu đề công việc.");
  } else if (unicodeLength(title) > 200) {
    addField(fields, "title", "Tiêu đề không được vượt quá 200 ký tự.");
  }
  return title;
}

function parseCreateDescription(
  formData: FormData,
  fields: Record<string, string[]>,
): string | undefined {
  const raw = rawString(formData, "description", fields);
  if (raw === undefined || raw === "") return undefined;
  if (unicodeLength(raw) > DESCRIPTION_MAX_UNICODE) {
    addField(fields, "description", "Mô tả không được vượt quá 10.000 ký tự.");
    return undefined;
  }
  return raw;
}

function parseUpdateDescription(
  formData: FormData,
  fields: Record<string, string[]>,
): string | null | undefined {
  const raw = rawString(formData, "description", fields);
  if (raw === undefined) return undefined;
  if (raw === "") return null;
  if (unicodeLength(raw) > DESCRIPTION_MAX_UNICODE) {
    addField(fields, "description", "Mô tả không được vượt quá 10.000 ký tự.");
    return undefined;
  }
  return raw;
}

function parseTrimmedReason(
  formData: FormData,
  fields: Record<string, string[]>,
): string | undefined {
  const raw = rawString(formData, "reason", fields);
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (unicodeLength(trimmed) > REASON_MAX_UNICODE) {
    addField(
      fields,
      "reason",
      "Lý do không được vượt quá 2.000 ký tự (không tính khoảng trắng đầu và cuối).",
    );
    return undefined;
  }
  return trimmed;
}

function parsePriority(
  formData: FormData,
  fields: Record<string, string[]>,
): TaskPriority {
  const value = text(formData, "priority");
  if (!PRIORITIES.has(value)) {
    addField(fields, "priority", "Chọn mức ưu tiên hợp lệ.");
    return "MEDIUM";
  }
  return value as TaskPriority;
}

function parseDeadlineType(
  formData: FormData,
  fields: Record<string, string[]>,
): TaskDeadlineType {
  const value = text(formData, "deadlineType");
  if (!DEADLINE_TYPES.has(value)) {
    addField(fields, "deadlineType", "Chọn loại hạn hợp lệ.");
    return "FLEXIBLE";
  }
  return value as TaskDeadlineType;
}

function parseAssignmentMode(
  formData: FormData,
  fields: Record<string, string[]>,
): TaskAssignmentMode {
  const value = text(formData, "assignmentMode");
  if (!ASSIGNMENT_MODES.has(value)) {
    addField(fields, "assignmentMode", "Chọn hình thức nhận việc hợp lệ.");
    return "DIRECT";
  }
  return value as TaskAssignmentMode;
}

function parseDeadline(formData: FormData, fields: Record<string, string[]>): string {
  const value = text(formData, "deadlineAt");
  if (!value) {
    addField(fields, "deadlineAt", "Chọn hạn hoàn thành.");
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    addField(fields, "deadlineAt", "Hạn hoàn thành không hợp lệ.");
    return "";
  }
  return date.toISOString();
}

export function parseExpectedVersion(
  formData: FormData,
  fields: Record<string, string[]>,
): number {
  const value = positiveInt(text(formData, "expectedVersion"));
  if (value === null) {
    addField(fields, "expectedVersion", "Phiên bản dữ liệu không hợp lệ.");
    return 0;
  }
  return value;
}

export function prepareCreateTaskPayload(
  formData: FormData,
): { ok: true; input: TaskCreateInput } | { ok: false; fields: Record<string, string[]> } {
  const fields: Record<string, string[]> = {};
  const teamId = text(formData, "teamId");
  const accountableUserId = text(formData, "accountableUserId");
  const milestoneId = text(formData, "milestoneId");
  const title = parseTitle(formData, fields);
  const description = parseCreateDescription(formData, fields);
  const priority = parsePriority(formData, fields);
  const deadlineAt = parseDeadline(formData, fields);
  const deadlineType = parseDeadlineType(formData, fields);
  const assignmentMode = parseAssignmentMode(formData, fields);
  const requiredPeople = positiveInt(text(formData, "requiredPeople"));
  const effort = effortValue(text(formData, "effortEstimateHours"));

  if (!teamId) addField(fields, "teamId", "Chọn nhóm phụ trách.");
  if (!accountableUserId) addField(fields, "accountableUserId", "Chọn người phê duyệt (A).");
  if (requiredPeople === null) {
    addField(fields, "requiredPeople", "Số người cần phải là số nguyên từ 1 trở lên.");
  }
  if (effort === undefined) {
    addField(
      fields,
      "effortEstimateHours",
      "Ước lượng phải là số không âm, tối đa 2 chữ số thập phân.",
    );
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, fields };
  }

  return {
    ok: true,
    input: {
      teamId,
      title,
      ...(description === undefined ? {} : { description }),
      accountableUserId,
      ...(milestoneId ? { milestoneId } : {}),
      priority,
      deadlineAt,
      deadlineType,
      ...(effort === null ? {} : { effortEstimateHours: effort }),
      requiredPeople: requiredPeople as number,
      assignmentMode,
      ...(list(formData, "requiredRoleIds").length
        ? { requiredRoleIds: list(formData, "requiredRoleIds") }
        : {}),
      ...(list(formData, "requiredSkillIds").length
        ? { requiredSkillIds: list(formData, "requiredSkillIds") }
        : {}),
    },
  };
}

export function prepareUpdateTaskPayload(
  formData: FormData,
): { ok: true; input: TaskUpdateInput } | { ok: false; fields: Record<string, string[]> } {
  const fields: Record<string, string[]> = {};
  const expectedVersion = parseExpectedVersion(formData, fields);
  const title = parseTitle(formData, fields);
  const description = parseUpdateDescription(formData, fields);
  const milestoneId = text(formData, "milestoneId");
  const initialMilestoneId = text(formData, "initialMilestoneId");
  const priority = parsePriority(formData, fields);
  const deadlineAt = parseDeadline(formData, fields);
  const initialDeadlineAt = text(formData, "initialDeadlineAt");
  const deadlineType = parseDeadlineType(formData, fields);
  const effort = effortValue(text(formData, "effortEstimateHours"));
  const reason = parseTrimmedReason(formData, fields);

  if (effort === undefined) {
    addField(
      fields,
      "effortEstimateHours",
      "Ước lượng phải là số không âm, tối đa 2 chữ số thập phân.",
    );
  }
  if (Object.keys(fields).length > 0) {
    return { ok: false, fields };
  }

  let deadlineUnchanged = false;
  if (initialDeadlineAt && deadlineAt) {
    const initialParsed = new Date(initialDeadlineAt);
    if (!Number.isNaN(initialParsed.getTime())) {
      deadlineUnchanged = initialParsed.toISOString() === deadlineAt;
    }
  }

  // Chỉ gửi milestoneId khi thực sự đổi. Bỏ chọn milestone đang có gửi null;
  // giữ nguyên thì không gửi để backend coi là no-op.
  let milestonePatch: string | null | undefined;
  if (milestoneId !== initialMilestoneId) {
    milestonePatch = milestoneId === "" ? null : milestoneId;
  }

  return {
    ok: true,
    input: {
      expectedVersion,
      title,
      ...(description === undefined ? {} : { description }),
      ...(milestonePatch === undefined ? {} : { milestoneId: milestonePatch }),
      priority,
      ...(deadlineUnchanged ? {} : { deadlineAt }),
      deadlineType,
      effortEstimateHours: effort ?? null,
      requiredRoleIds: list(formData, "requiredRoleIds"),
      requiredSkillIds: list(formData, "requiredSkillIds"),
      ...(reason === undefined ? {} : { reason }),
    },
  };
}
