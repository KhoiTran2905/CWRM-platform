import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import {
  createTaskServer,
  listTasksFromSearchParamsServer,
} from "@/lib/task/server";

/** Proxy GET /api/tasks -> GET /tasks của backend, giữ cookie HttpOnly. */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const page = await listTasksFromSearchParamsServer(url.searchParams);
    return taskJson(page);
  } catch (error) {
    return taskFailureResponse(error);
  }
}

/** Proxy POST /api/tasks -> POST /tasks của backend. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const body = await readJsonObject(request);
  if (!body) {
    return validationFailure({
      request: ["Body phải là một đối tượng JSON."],
    });
  }
  try {
    const task = await createTaskServer(body);
    return taskJson(task, 201);
  } catch (error) {
    return taskFailureResponse(error);
  }
}
