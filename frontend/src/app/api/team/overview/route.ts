import { ACCESS_COOKIE } from "@/lib/auth/server";
import { failureResponse } from "@/lib/auth/route-utils";
import { getTeamOverview } from "@/lib/team/server";

export async function GET() {
  try {
    const data = await getTeamOverview();
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = failureResponse(error);
    if (response.status === 401) response.cookies.delete(ACCESS_COOKIE);
    return response;
  }
}
