import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { updateTeamMemberMainRole } from "@/lib/team/server";
import { isPositiveInteger, isUuid } from "@/lib/team/validation";

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ teamId: string; userId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { teamId, userId } = await ctx.params;
  const body = await request.json().catch(() => null) as { mainRoleId?: unknown; expectedVersion?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalidRequest();
  const mainRoleId = body.mainRoleId;
  if (mainRoleId !== null && !isUuid(mainRoleId)) return invalidRequest();
  if (!isPositiveInteger(body.expectedVersion)) return invalidRequest();
  try {
    const data = await updateTeamMemberMainRole(teamId, userId, {
      mainRoleId,
      expectedVersion: body.expectedVersion,
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
