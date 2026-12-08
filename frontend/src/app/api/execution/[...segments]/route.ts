import { accessToken } from "@/lib/auth/server";
import { forbiddenOrigin, sameOrigin } from "@/lib/auth/route-utils";
import { validatePage } from "@/lib/assignment/pagination";
import { taskBackendRequest } from "@/lib/task/backend";
import { TaskApiError } from "@/lib/task/errors";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
} from "@/lib/task/route-helpers";
import {
  assignmentRef,
  executionPayload,
  taskRef,
  uuid,
  validateBlocker,
  validateBlockerResult,
  validateInterventionResult,
  validateProgressResult,
  validateProgressUpdate,
  validateTaskComment,
  validateTaskDependency,
  validateWorkUpdate,
} from "@/lib/execution/validation";
import type { ExecutionAction } from "@/lib/execution/contract";

type Context = { params: Promise<{ segments: string[] }> };

const LIST_PATHS: Record<string, string> = {
  progress: "progress-updates",
  blockers: "blockers",
  comments: "comments",
  "work-updates": "work-updates",
  dependencies: "dependencies",
};

const ITEM_VALIDATORS: Record<string, (value: unknown) => unknown> = {
  progress: validateProgressUpdate,
  blockers: validateBlocker,
  comments: validateTaskComment,
  "work-updates": validateWorkUpdate,
  dependencies: validateTaskDependency,
};

const POST_PATHS: Partial<Record<ExecutionAction, (id: string) => string>> = {
  progress: (id) => `/tasks/${id}/progress-updates`,
  intervention: (id) => `/tasks/${id}/management-interventions`,
  blocker: (id) => `/tasks/${id}/blockers`,
  resolve: (id) => `/blockers/${id}/resolve`,
  comment: (id) => `/tasks/${id}/comments`,
  "work-update": (id) => `/tasks/${id}/work-updates`,
  dependency: (id) => `/tasks/${id}/dependencies`,
  "dependency-remove": (id) => `/dependencies/${id}/remove`,
  block: (id) => `/tasks/${id}/block`,
  unblock: (id) => `/tasks/${id}/unblock`,
};

const PATCH_PATHS: Partial<Record<ExecutionAction, (id: string) => string>> = {
  effort: (id) => `/assignments/${id}/effort-allocation`,
  remaining: (id) => `/assignments/${id}/remaining-effort`,
};

async function token(): Promise<string> {
  const value = await accessToken();
  if (!value)
    throw new TaskApiError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập lại.");
  return value;
}

function entityId(value: string, message: string): string {
  if (!uuid(value)) throw new TaskApiError(400, "VALIDATION_ERROR", message);
  return encodeURIComponent(value);
}

function readQuery(request: Request): string {
  const query = new URL(request.url).searchParams;
  for (const key of query.keys())
    if (
      !["page", "pageSize"].includes(key) ||
      query.getAll(key).length !== 1
    )
      throw new TaskApiError(400, "VALIDATION_ERROR", "Phân trang không hợp lệ.");
  return query.toString();
}

export async function GET(request: Request, context: Context) {
  try {
    const { segments } = await context.params;
    const [kind, rawId] = segments;
    if (segments.length !== 2 || !LIST_PATHS[kind])
      throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy danh sách.");
    const id = entityId(rawId, "Mã công việc không hợp lệ.");
    const query = readQuery(request);
    const data = await taskBackendRequest<unknown>(
      `/tasks/${id}/${LIST_PATHS[kind]}?${query}`,
      { token: await token() },
    );
    const page = validatePage(data);
    const validateItem = ITEM_VALIDATORS[kind];
    return taskJson({ ...page, items: page.items.map(validateItem) });
  } catch (error) {
    return taskFailureResponse(error);
  }
}

export async function POST(request: Request, context: Context) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  try {
    const { segments } = await context.params;
    const [rawAction, rawId] = segments;
    const action = rawAction as ExecutionAction;
    const pathFor = POST_PATHS[action];
    if (segments.length !== 2 || !pathFor)
      throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy thao tác.");
    const id = entityId(rawId, "Mã đối tượng không hợp lệ.");
    const body = executionPayload(action, await readJsonObject(request));
    const data = await taskBackendRequest<unknown>(pathFor(id), {
      method: "POST",
      body,
      token: await token(),
    });
    switch (action) {
      case "progress":
        return taskJson(validateProgressResult(data), 201);
      case "intervention":
        return taskJson(validateInterventionResult(data));
      case "blocker":
        return taskJson(validateBlockerResult(data), 201);
      case "resolve":
        return taskJson(validateBlockerResult(data));
      case "comment":
        return taskJson(validateTaskComment(data), 201);
      case "work-update":
        return taskJson(validateWorkUpdate(data), 201);
      case "dependency":
        return taskJson(validateTaskDependency(data), 201);
      case "dependency-remove":
        return new Response(null, {
          status: 204,
          headers: { "Cache-Control": "no-store" },
        });
      case "block":
      case "unblock":
        return taskJson(taskRef(data));
      default:
        throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy thao tác.");
    }
  } catch (error) {
    return taskFailureResponse(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  if (!sameOrigin(request)) return forbiddenOrigin();
  try {
    const { segments } = await context.params;
    const [rawAction, rawId] = segments;
    const action = rawAction as ExecutionAction;
    const pathFor = PATCH_PATHS[action];
    if (segments.length !== 2 || !pathFor)
      throw new TaskApiError(404, "NOT_FOUND", "Không tìm thấy thao tác.");
    const id = entityId(rawId, "Mã phân công không hợp lệ.");
    const body = executionPayload(action, await readJsonObject(request));
    const data = await taskBackendRequest<unknown>(pathFor(id), {
      method: "PATCH",
      body,
      token: await token(),
    });
    return taskJson(assignmentRef(data));
  } catch (error) {
    return taskFailureResponse(error);
  }
}
