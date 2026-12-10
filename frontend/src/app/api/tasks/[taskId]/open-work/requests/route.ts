import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import {
  createOpenWorkRequestServer,
  listTaskOpenWorkRequestsServer,
} from "@/lib/assignment/server";
import { parseOpenWorkRequestListQuery } from "@/lib/assignment/validation";

/** Proxy GET /api/tasks/{taskId}/open-work/requests. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const { taskId } = await params;
  const url = new URL(request.url);
  const query = parseOpenWorkRequestListQuery(url.searchParams, "task");
  if (!query.ok) return validationFailure(query.fields);
  try {
    return taskJson(await listTaskOpenWorkRequestsServer(taskId, query.value));
  } catch (error) {
    return taskFailureResponse(error);
  }
}

/** Proxy POST /api/tasks/{taskId}/open-work/requests (ứng tuyển Open Work). */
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
    return taskJson(await createOpenWorkRequestServer(taskId, body), 201);
  } catch (error) {
    return taskFailureResponse(error);
  }
}
