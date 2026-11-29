import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { getTaskServer, updateTaskServer } from "@/lib/task/server";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const { taskId } = await params;
  try {
    const task = await getTaskServer(taskId);
    return taskJson(task);
  } catch (error) {
    return taskFailureResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { taskId } = await params;
  const body = await readJsonObject(request);
  if (!body) {
    return validationFailure({
      request: ["Body phải là một đối tượng JSON."],
    });
  }
  try {
    const task = await updateTaskServer(taskId, body);
    return taskJson(task);
  } catch (error) {
    return taskFailureResponse(error);
  }
}
