import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "@/lib/task/route-helpers";
import { parseMilestoneListQuery } from "@/lib/milestone/validation";
import {
  createMilestoneServer,
  listMilestonesServer,
} from "@/lib/milestone/server";

/** Proxy GET /api/teams/{teamId}/milestones -> GET /teams/{teamId}/milestones. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ teamId: string }> },
) {
  const { teamId } = await params;
  const url = new URL(request.url);
  const query = parseMilestoneListQuery(url.searchParams);
  if (!query.ok) return validationFailure(query.fields);
  try {
    const page = await listMilestonesServer(teamId, query.value);
    return taskJson(page);
  } catch (error) {
    return taskFailureResponse(error);
  }
}

/** Proxy POST /api/teams/{teamId}/milestones -> POST /teams/{teamId}/milestones. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ teamId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { teamId } = await params;
  const body = await readJsonObject(request);
  if (!body) {
    return validationFailure({
      request: ["Body phải là một đối tượng JSON."],
    });
  }
  try {
    const milestone = await createMilestoneServer(teamId, body);
    return taskJson(milestone, 201);
  } catch (error) {
    return taskFailureResponse(error);
  }
}
