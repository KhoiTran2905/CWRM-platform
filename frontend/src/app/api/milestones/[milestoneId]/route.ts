import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { updateMilestoneServer } from "@/lib/milestone/server";

/** Proxy PATCH /api/milestones/{milestoneId} -> PATCH /milestones/{milestoneId}. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ milestoneId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { milestoneId } = await params;
  const body = await readJsonObject(request);
  if (!body) {
    return validationFailure({
      request: ["Body phải là một đối tượng JSON."],
    });
  }
  try {
    const milestone = await updateMilestoneServer(milestoneId, body);
    return taskJson(milestone);
  } catch (error) {
    return taskFailureResponse(error);
  }
}
