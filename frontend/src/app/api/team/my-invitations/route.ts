import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse } from "@/lib/auth/route-utils";
import { listMyInvitations } from "@/lib/team/server";

export async function GET() {
  try {
    const items = await listMyInvitations();
    return Response.json(items, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
