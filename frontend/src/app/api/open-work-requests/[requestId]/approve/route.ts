import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { approveOpenWorkRequestServer } from "@/lib/assignment/server";

/** Proxy POST /api/open-work-requests/{requestId}/approve. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ requestId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { requestId } = await params;
  const body = await readJsonObject(request);
  if (!body) {
    return validationFailure({
      request: ["Body phải là một đối tượng JSON."],
    });
  }
  try {
    return taskJson(await approveOpenWorkRequestServer(requestId, body));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
