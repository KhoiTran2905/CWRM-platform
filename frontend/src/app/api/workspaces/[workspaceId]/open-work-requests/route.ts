import {
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { listWorkspaceOpenWorkRequestsServer } from "@/lib/assignment/server";
import { parseOpenWorkRequestListQuery } from "@/lib/assignment/validation";

/** Proxy GET /api/workspaces/{workspaceId}/open-work-requests (Manager). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await params;
  const url = new URL(request.url);
  const query = parseOpenWorkRequestListQuery(url.searchParams, "workspace");
  if (!query.ok) return validationFailure(query.fields);
  try {
    return taskJson(
      await listWorkspaceOpenWorkRequestsServer(workspaceId, query.value),
    );
  } catch (error) {
    return taskFailureResponse(error);
  }
}
