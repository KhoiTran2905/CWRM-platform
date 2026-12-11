import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import { taskFailureResponse, taskJson } from "@/lib/task/route-helpers";
import { withdrawOpenWorkRequestServer } from "@/lib/assignment/server";

/** Proxy POST /api/open-work-requests/{requestId}/withdraw. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ requestId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { requestId } = await params;
  try {
    return taskJson(await withdrawOpenWorkRequestServer(requestId));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
