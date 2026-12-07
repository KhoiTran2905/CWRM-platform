import {
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { listTaskAssignmentsServer } from "@/lib/assignment/server";
import { parseAssignmentListQuery } from "@/lib/assignment/validation";

/** Proxy GET /api/tasks/{taskId}/assignments. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const { taskId } = await params;
  const url = new URL(request.url);
  const query = parseAssignmentListQuery(url.searchParams);
  if (!query.ok) return validationFailure(query.fields);
  try {
    return taskJson(await listTaskAssignmentsServer(taskId, query.value));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
