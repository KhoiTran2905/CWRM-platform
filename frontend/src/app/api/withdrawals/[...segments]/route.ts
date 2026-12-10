import { accessToken } from "@/lib/auth/server";
import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import { taskBackendRequest } from "@/lib/task/backend";
import { TaskApiError } from "@/lib/task/errors";
import {
  taskFailureResponse,
  taskJson,
  readJsonObject,
} from "@/lib/task/route-helpers";
import {
  withdrawalPayload,
  validateWithdrawal,
  type WithdrawalAction,
} from "@/lib/assignment/withdrawal";
import { validatePage } from "@/lib/assignment/pagination";
type Context = { params: Promise<{ segments: string[] }> };
async function token() {
  const value = await accessToken();
  if (!value)
    throw new TaskApiError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập lại.");
  return value;
}
function id(value: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      value,
    )
  )
    throw new TaskApiError(400, "VALIDATION_ERROR", "Mã yêu cầu không hợp lệ.");
  return encodeURIComponent(value);
}
export async function GET(request: Request, context: Context) {
  try {
    const { segments } = await context.params;
    if (segments.length !== 2 || segments[0] !== "workspace")
      throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy danh sách.");
    const query = new URL(request.url).searchParams;
    for (const key of query.keys())
      if (
        !["page", "pageSize", "status", "taskId"].includes(key) ||
        query.getAll(key).length !== 1
      )
        throw new TaskApiError(400, "VALIDATION_ERROR", "Bộ lọc không hợp lệ.");
    const data = await taskBackendRequest<unknown>(
      `/workspaces/${id(segments[1])}/withdrawal-requests?${query}`,
      { token: await token() },
    );
    const page = validatePage(data);
    return taskJson({ ...page, items: page.items.map(validateWithdrawal) });
  } catch (e) {
    return taskFailureResponse(e);
  }
}
export async function POST(request: Request, context: Context) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  try {
    const { segments } = await context.params;
    const [action, key] = segments;
    if (
      segments.length !== 2 ||
      !["request", "replacement", "cancel", "approve", "reject"].includes(
        action,
      )
    )
      throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy thao tác.");
    const body = withdrawalPayload(
      action as WithdrawalAction,
      await readJsonObject(request),
    );
    const path =
      action === "request"
        ? `/assignments/${id(key)}/withdrawal-requests`
        : action === "replacement"
          ? `/assignments/${id(key)}/replacements`
          : `/withdrawal-requests/${id(key)}/${action}`;
    const data = await taskBackendRequest<Record<string, unknown>>(path, {
      method: "POST",
      token: await token(),
      body,
    });
    if (!data || typeof data.id !== "string" || !Number.isInteger(data.version))
      throw new TaskApiError(
        502,
        "INVALID_API_RESPONSE",
        "Phản hồi thao tác không hợp lệ.",
      );
    return taskJson(
      action === "replacement" ? data : validateWithdrawal(data),
      action === "request" || action === "replacement" ? 201 : 200,
    );
  } catch (e) {
    return taskFailureResponse(e);
  }
}
