"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createTaskServer as createTask,
  updateTaskServer as updateTask,
  updateTaskRequiredPeopleServer as updateTaskRequiredPeople,
} from "@/lib/task/server";
import { toTaskErrorInfo } from "@/components/task/errors";
import {
  parseExpectedVersion,
  prepareCreateTaskPayload,
  prepareUpdateTaskPayload,
} from "@/components/task/task-action-payload";

export interface TaskFormState {
  status: "idle" | "error" | "conflict" | "success";
  code?: string;
  message?: string;
  fields?: Record<string, string[]>;
  currentVersion?: number;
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

function validationErrorState(fields: Record<string, string[]>): TaskFormState {
  return {
    status: "error",
    code: "VALIDATION_ERROR",
    message: "Vui lòng kiểm tra lại các trường được đánh dấu.",
    fields,
  };
}

export async function createTaskAction(
  _previous: TaskFormState,
  formData: FormData,
): Promise<TaskFormState> {
  const prepared = prepareCreateTaskPayload(formData);
  if (!prepared.ok) {
    return validationErrorState(prepared.fields);
  }

  let task;
  try {
    task = await createTask(prepared.input);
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
  const prepared = prepareUpdateTaskPayload(formData);
  if (!prepared.ok) {
    return validationErrorState(prepared.fields);
  }

  let task;
  try {
    task = await updateTask(taskId, prepared.input);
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
  const rawPeople = formData.get("requiredPeople");
  const peopleStr = typeof rawPeople === "string" ? rawPeople.trim() : "";
  const parsedPeople = /^\d+$/.test(peopleStr) ? Number(peopleStr) : NaN;
  const requiredPeople =
    Number.isSafeInteger(parsedPeople) && parsedPeople >= 1 ? parsedPeople : null;

  if (requiredPeople === null) {
    fields.requiredPeople = ["Số người cần phải là số nguyên từ 1 trở lên."];
  }
  if (Object.keys(fields).length > 0) {
    return validationErrorState(fields);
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
