import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { approveCapacity } from "@/lib/team/server";
import { isPositiveInteger, isUuid, isWeeklyHours } from "@/lib/team/validation";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ userId: string }> },
) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const { userId } = await ctx.params;
  if (!isUuid(userId)) return invalidRequest();
  const body = await request.json().catch(() => null) as { approvedWeeklyHours?: unknown; expectedVersion?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalidRequest();
  if (!isWeeklyHours(body.approvedWeeklyHours) || !isPositiveInteger(body.expectedVersion)) return invalidRequest();
  try {
    const data = await approveCapacity(userId, {
      approvedWeeklyHours: body.approvedWeeklyHours,
      expectedVersion: body.expectedVersion,
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
