import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { respondToAssignmentServer } from "@/lib/assignment/server";

/** Proxy POST /api/assignments/{assignmentId}/respond. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ assignmentId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { assignmentId } = await params;
  const body = await readJsonObject(request);
  if (!body) {
    return validationFailure({
      request: ["Body phải là một đối tượng JSON."],
    });
  }
  try {
    return taskJson(await respondToAssignmentServer(assignmentId, body));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
