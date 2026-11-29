import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse, forbiddenOrigin, invalidRequest, sameOrigin } from "@/lib/auth/route-utils";
import { inviteWorkspaceMember } from "@/lib/team/server";
import { isValidEmail } from "@/lib/team/validation";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalidRequest();
  if (!isValidEmail(body.email)) return invalidRequest();
  try {
    const data = await inviteWorkspaceMember(body.email.trim().toLowerCase());
    return Response.json(data, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
