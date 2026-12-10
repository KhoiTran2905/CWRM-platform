import { TaskApiError } from "./errors";

interface TaskBackendRequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  token: string;
}

interface BackendErrorEnvelope {
  error?: {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
}

function apiBaseUrl(): string {
  const value = process.env.CWRM_API_BASE_URL?.replace(/\/$/, "");
  if (!value) {
    throw new TaskApiError(
      503,
      "API_NOT_CONFIGURED",
      "Chưa cấu hình CWRM_API_BASE_URL cho frontend.",
    );
  }
  return value;
}

function detailsOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

/**
 * Gọi backend CWRM với token trong cookie HttpOnly. Giữ nguyên toàn bộ
 * error.details (fields, currentVersion, unsupportedFilters...) thay vì chỉ
 * lấy fields như backendRequest của luồng auth/workspace.
 */
export async function taskBackendRequest<T>(
  path: string,
  options: TaskBackendRequestOptions,
): Promise<T> {
  const baseUrl = apiBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(options.body === undefined
          ? {}
          : { "Content-Type": "application/json" }),
        Authorization: `Bearer ${options.token}`,
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  } catch (error) {
    if (error instanceof TaskApiError) throw error;
    throw new TaskApiError(
      503,
      "API_UNAVAILABLE",
      "Không kết nối được API. Vui lòng kiểm tra backend và thử lại.",
    );
  }

  if (!response.ok) {
    const body = (await response
      .json()
      .catch(() => null)) as BackendErrorEnvelope | null;
    const detail = body?.error;
    throw new TaskApiError(
      response.status,
      typeof detail?.code === "string" ? detail.code : "API_ERROR",
      typeof detail?.message === "string"
        ? detail.message
        : `API trả lỗi ${response.status}.`,
      detailsOf(detail?.details),
    );
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
