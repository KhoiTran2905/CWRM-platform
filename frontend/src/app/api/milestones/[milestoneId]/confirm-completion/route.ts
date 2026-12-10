import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { confirmMilestoneCompletionServer } from "@/lib/milestone/server";

/** Proxy POST /api/milestones/{milestoneId}/confirm-completion. */
export async function POST(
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
    const milestone = await confirmMilestoneCompletionServer(
      milestoneId,
      body,
    );
    return taskJson(milestone);
  } catch (error) {
    return taskFailureResponse(error);
  }
}
