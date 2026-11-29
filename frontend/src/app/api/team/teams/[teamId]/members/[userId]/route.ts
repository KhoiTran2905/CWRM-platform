import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { removeTeamMember } from "@/lib/team/server";
import { isUuid } from "@/lib/team/validation";

export async function DELETE(
  request: Request,
  ctx: { params: Promise<{ teamId: string; userId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { teamId, userId } = await ctx.params;
  if (!isUuid(teamId) || !isUuid(userId)) return invalidRequest();
  try {
    await removeTeamMember(teamId, userId);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
