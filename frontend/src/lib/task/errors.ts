export interface FieldErrors {
  [field: string]: string[];
}

export interface TaskApiFailure {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown> & { fields?: FieldErrors };
  };
}

/**
 * Lỗi của tầng Task. Giữ nguyên code/message/details từ backend để UI phân biệt
 * 409 VERSION_CONFLICT, 422 FILTER_NOT_AVAILABLE, 422 MILESTONE_TEAM_MISMATCH...
 */
export class TaskApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "TaskApiError";
  }

  get fields(): FieldErrors {
    const value = this.details.fields;
    return isFieldErrors(value) ? value : {};
  }
}

function isFieldErrors(value: unknown): value is FieldErrors {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(
    (messages) =>
      Array.isArray(messages) &&
      messages.every((message) => typeof message === "string"),
  );
}

/** Đọc phản hồi proxy/browser; ném TaskApiError giữ nguyên phong bì lỗi contract. */
export async function readTaskResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = body as TaskApiFailure | null;
    const detail = failure?.error;
    throw new TaskApiError(
      response.status,
      detail?.code ?? "API_ERROR",
      detail?.message ?? `API trả lỗi ${response.status}.`,
      detail?.details ?? {},
    );
  }
  return body as T;
}
