import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { addTeamMember } from "@/lib/team/server";
import { isUuid } from "@/lib/team/validation";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ teamId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { teamId } = await ctx.params;
  if (!isUuid(teamId)) return invalidRequest();
  const body = (await request.json().catch(() => null)) as { userId?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalidRequest();
  if (!isUuid(body.userId)) return invalidRequest();
  try {
    const data = await addTeamMember(teamId, body.userId);
    return Response.json(data, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
