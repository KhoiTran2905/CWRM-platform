import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { createTeam } from "@/lib/team/server";
import { parseTrimmedName } from "@/lib/team/validation";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalidRequest();
  const name = parseTrimmedName(body.name, 160);
  if (!name) return invalidRequest();
  try {
    const data = await createTeam(name);
    return Response.json(data, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
