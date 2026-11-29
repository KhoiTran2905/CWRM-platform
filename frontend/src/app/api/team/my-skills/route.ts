import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { replaceMySkills } from "@/lib/team/server";
import { isPositiveInteger, isStringArray, normalizeSkillIds } from "@/lib/team/validation";

export async function PUT(request: Request) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const body = await request.json().catch(() => null) as { skillIds?: unknown; expectedVersion?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalidRequest();
  if (!isStringArray(body.skillIds) || !isPositiveInteger(body.expectedVersion)) return invalidRequest();
  try {
    const data = await replaceMySkills({
      skillIds: normalizeSkillIds(body.skillIds),
      expectedVersion: body.expectedVersion,
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
