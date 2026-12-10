import {
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { listMyOpenWorkRequestsServer } from "@/lib/assignment/server";
import { parseOpenWorkRequestListQuery } from "@/lib/assignment/validation";

/** Proxy GET /api/open-work-requests -> request Open Work của chính người gọi. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = parseOpenWorkRequestListQuery(url.searchParams, "mine");
  if (!query.ok) return validationFailure(query.fields);
  try {
    return taskJson(await listMyOpenWorkRequestsServer(query.value));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
