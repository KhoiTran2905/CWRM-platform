import {
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { listMyAssignmentsServer } from "@/lib/assignment/server";
import { parseAssignmentListQuery } from "@/lib/assignment/validation";

/** Proxy GET /api/assignments -> GET /assignments (assignment của chính người gọi). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = parseAssignmentListQuery(url.searchParams, {
    allowWorkspaceId: true,
  });
  if (!query.ok) return validationFailure(query.fields);
  try {
    return taskJson(await listMyAssignmentsServer(query.value));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
