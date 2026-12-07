import { taskFailureResponse, taskJson } from "@/lib/task/route-helpers";
import { checkOpenWorkEligibilityServer } from "@/lib/assignment/server";

/** Proxy GET /api/tasks/{taskId}/open-work/eligibility. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const { taskId } = await params;
  try {
    return taskJson(await checkOpenWorkEligibilityServer(taskId));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
