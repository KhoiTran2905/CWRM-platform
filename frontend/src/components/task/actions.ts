"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createTaskServer as createTask,
  updateTaskServer as updateTask,
  updateTaskRequiredPeopleServer as updateTaskRequiredPeople,
} from "@/lib/task/server";
import type {
  TaskAssignmentMode,
  TaskCreateInput,
  TaskDeadlineType,
  TaskPriority,
  TaskUpdateInput,
} from "@/lib/task/types";
import { toTaskErrorInfo } from "@/components/task/errors";

export interface TaskFormState {
  status: "idle" | "error" | "conflict" | "success";
  code?: string;
  message?: string;
  fields?: Record<string, string[]>;
  currentVersion?: number;
}

const PRIORITIES = new Set(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
const ASSIGNMENT_MODES = new Set(["DIRECT", "OPEN_WORK"]);
const DEADLINE_TYPES = new Set(["FIXED", "FLEXIBLE"]);

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function optionalText(formData: FormData, name: string): string | undefined {
  const value = text(formData, name);
  return value ? value : undefined;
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
  } else if (Array.from(title).length > 200) {
    addField(fields, "title", "Tiêu đề không được vượt quá 200 ký tự.");
  }
  return title;
}

function parseDescription(formData: FormData): string | null {
  const description = text(formData, "description");
  return description ? description : null;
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

function parseExpectedVersion(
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

function errorState(error: unknown): TaskFormState {
  const info = toTaskErrorInfo(error);
  if (info.status === 401) {
    redirect("/login?expired=1");
  }
  if (info.code === "VERSION_CONFLICT") {
    return {
      status: "conflict",
      code: info.code,
      message: info.message,
      currentVersion: info.currentVersion,
    };
  }
  return {
    status: "error",
    code: info.code,
    message: info.message,
    fields: info.fields,
  };
}

export async function createTaskAction(
  _previous: TaskFormState,
  formData: FormData,
): Promise<TaskFormState> {
  const fields: Record<string, string[]> = {};
  const teamId = text(formData, "teamId");
  const accountableUserId = text(formData, "accountableUserId");
  const title = parseTitle(formData, fields);
  const priority = parsePriority(formData, fields);
  const deadlineAt = parseDeadline(formData, fields);
  const deadlineType = parseDeadlineType(formData, fields);
  const assignmentMode = parseAssignmentMode(formData, fields);
  const requiredPeople = positiveInt(text(formData, "requiredPeople"));
  const effort = effortValue(text(formData, "effortEstimateHours"));

  if (!teamId) addField(fields, "teamId", "Chọn nhóm phụ trách.");
  if (!accountableUserId) addField(fields, "accountableUserId", "Chọn người phê duyệt (A).");
  if (requiredPeople === null) addField(fields, "requiredPeople", "Số người cần phải là số nguyên từ 1 trở lên.");
  if (effort === undefined) addField(fields, "effortEstimateHours", "Ước lượng phải là số không âm, tối đa 2 chữ số thập phân.");

  if (Object.keys(fields).length > 0) {
    return {
      status: "error",
      code: "VALIDATION_ERROR",
      message: "Vui lòng kiểm tra lại các trường được đánh dấu.",
      fields,
    };
  }

  const description = parseDescription(formData);
  const input: TaskCreateInput = {
    teamId,
    title,
    ...(description === null ? {} : { description }),
    accountableUserId,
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
  };

  let task;
  try {
    task = await createTask(input);
  } catch (error) {
    return errorState(error);
  }

  revalidatePath("/tasks");
  redirect(`/tasks/${task.id}`);
}

export async function updateTaskAction(
  taskId: string,
  _previous: TaskFormState,
  formData: FormData,
): Promise<TaskFormState> {
  const fields: Record<string, string[]> = {};
  const expectedVersion = parseExpectedVersion(formData, fields);
  const title = parseTitle(formData, fields);
  const priority = parsePriority(formData, fields);
  const deadlineAt = parseDeadline(formData, fields);
  const initialDeadlineAt = text(formData, "initialDeadlineAt");
  const deadlineType = parseDeadlineType(formData, fields);
  const effort = effortValue(text(formData, "effortEstimateHours"));
  const reason = optionalText(formData, "reason");

  if (effort === undefined) {
    addField(fields, "effortEstimateHours", "Ước lượng phải là số không âm, tối đa 2 chữ số thập phân.");
  }
  if (Object.keys(fields).length > 0) {
    return {
      status: "error",
      code: "VALIDATION_ERROR",
      message: "Vui lòng kiểm tra lại các trường được đánh dấu.",
      fields,
    };
  }

  let deadlineUnchanged = false;
  if (initialDeadlineAt && deadlineAt) {
    const initialParsed = new Date(initialDeadlineAt);
    if (!Number.isNaN(initialParsed.getTime())) {
      deadlineUnchanged = initialParsed.toISOString() === deadlineAt;
    }
  }

  const input: TaskUpdateInput = {
    expectedVersion,
    title,
    description: parseDescription(formData),
    priority,
    ...(deadlineUnchanged ? {} : { deadlineAt }),
    deadlineType,
    effortEstimateHours: effort ?? null,
    requiredRoleIds: list(formData, "requiredRoleIds"),
    requiredSkillIds: list(formData, "requiredSkillIds"),
    ...(reason ? { reason } : {}),
  };

  let task;
  try {
    task = await updateTask(taskId, input);
  } catch (error) {
    return errorState(error);
  }

  revalidatePath("/tasks");
  revalidatePath(`/tasks/${task.id}`);
  revalidatePath(`/tasks/${task.id}/edit`);
  redirect(`/tasks/${task.id}`);
}

export async function updateRequiredPeopleAction(
  taskId: string,
  _previous: TaskFormState,
  formData: FormData,
): Promise<TaskFormState> {
  const fields: Record<string, string[]> = {};
  const expectedVersion = parseExpectedVersion(formData, fields);
  const requiredPeople = positiveInt(text(formData, "requiredPeople"));

  if (requiredPeople === null) {
    addField(fields, "requiredPeople", "Số người cần phải là số nguyên từ 1 trở lên.");
  }
  if (Object.keys(fields).length > 0) {
    return {
      status: "error",
      code: "VALIDATION_ERROR",
      message: "Vui lòng kiểm tra lại các trường được đánh dấu.",
      fields,
    };
  }

  try {
    await updateTaskRequiredPeople(taskId, {
      expectedVersion,
      requiredPeople: requiredPeople as number,
    });
  } catch (error) {
    return errorState(error);
  }

  revalidatePath("/tasks");
  revalidatePath(`/tasks/${taskId}`);
  revalidatePath(`/tasks/${taskId}/edit`);
  return {
    status: "success",
    message: "Đã cập nhật số người cần cho công việc.",
  };
}
