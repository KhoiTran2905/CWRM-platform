import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { closeOpenWorkRegistrationServer } from "@/lib/assignment/server";

/** Proxy POST /api/tasks/{taskId}/open-work/close. */
export async function POST(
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
    return taskJson(await closeOpenWorkRegistrationServer(taskId, body));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
