import {
  TaskApiError,
  readTaskResponse,
  type FieldErrors,
} from "@/lib/task/errors";

export { TaskApiError, readTaskResponse };
export type { FieldErrors };

export interface MilestoneErrorInfo {
  status: number;
  code: string;
  message: string;
  fields: Record<string, string[]>;
  details?: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fieldsOf(value: unknown): Record<string, string[]> {
  if (value instanceof TaskApiError) return value.fields;
  if (!isRecord(value)) return {};
  const fields = value.fields;
  if (!isRecord(fields)) return {};
  const result: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(fields)) {
    if (
      Array.isArray(messages) &&
      messages.every((message) => typeof message === "string")
    ) {
      result[key] = messages as string[];
    }
  }
  return result;
}

/**
 * Chuyển lỗi tầng Milestone sang thông điệp tiếng Việt tự nhiên cho UI.
 * Không lộ expectedVersion, tên schema hay enum kỹ thuật của backend.
 */
function naturalMessage(status: number, code: string): string | undefined {
  switch (code) {
    case "VERSION_CONFLICT":
      return "Dữ liệu đã được thay đổi bởi người khác. Vui lòng tải lại rồi thử lại.";
    case "INVALID_STATE_TRANSITION":
      return "Milestone không ở trạng thái phù hợp để thực hiện thao tác này.";
    case "FORBIDDEN":
      return "Bạn không có quyền thực hiện thao tác này.";
    case "NOT_FOUND":
      return "Không tìm thấy dữ liệu hoặc bạn không còn quyền xem.";
    case "VALIDATION_ERROR":
      return "Dữ liệu gửi lên không hợp lệ.";
    case "UNAUTHENTICATED":
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    default:
      break;
  }

  switch (status) {
    case 409:
      return "Dữ liệu đã được thay đổi bởi người khác. Vui lòng tải lại rồi thử lại.";
    case 422:
      return "Milestone không ở trạng thái phù hợp để thực hiện thao tác này.";
    case 403:
      return "Bạn không có quyền thực hiện thao tác này.";
    case 404:
      return "Không tìm thấy dữ liệu hoặc bạn không còn quyền xem.";
    case 400:
      return "Dữ liệu gửi lên không hợp lệ.";
    case 401:
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    default:
      return undefined;
  }
}

export function toMilestoneErrorInfo(error: unknown): MilestoneErrorInfo {
  if (error instanceof TaskApiError) {
    return {
      status: error.status,
      code: error.code,
      message:
        naturalMessage(error.status, error.code) ??
        error.message ??
        "Đã xảy ra lỗi. Vui lòng thử lại.",
      fields: error.fields,
      details: error.details,
    };
  }

  if (error instanceof Error) {
    return {
      status: 500,
      code: "INTERNAL_ERROR",
      message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại.",
      fields: {},
      details: {},
    };
  }

  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại.",
    fields: fieldsOf(error),
    details: {},
  };
}
