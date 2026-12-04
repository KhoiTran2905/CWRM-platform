import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { declineInvitation } from "@/lib/team/server";
import { isUuid } from "@/lib/team/validation";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ invitationId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { invitationId } = await ctx.params;
  if (!isUuid(invitationId)) return invalidRequest();
  try {
    const data = await declineInvitation(invitationId);
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
