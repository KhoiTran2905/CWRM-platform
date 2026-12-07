import {
  TaskApiError,
  readTaskResponse,
  type FieldErrors,
} from "@/lib/task/errors";

export { TaskApiError, readTaskResponse };
export type { FieldErrors };

export interface AssignmentErrorInfo {
  status: number;
  code: string;
  message: string;
  fields: Record<string, string[]>;
  details?: Record<string, unknown>;
  invalidUserIds?: string[];
}

const FALLBACK_MESSAGE = "Đã xảy ra lỗi. Vui lòng thử lại.";
const CAPACITY_MESSAGE =
  "Task đã đủ số người nhận hoặc không còn đủ chỗ cho lời mời này.";
const UNIQUE_MESSAGE =
  "Một số người đã là người nhận hoặc đang có đề nghị giao việc trên task này.";
const TEMPORARILY_FULL_MESSAGE =
  "Tạm thời hết suất nhận việc do có lời mời đang chờ xác nhận.";
const VERSION_CONFLICT_MESSAGE =
  "Dữ liệu đã được thay đổi bởi người khác. Vui lòng tải lại rồi thử lại.";
const OPEN_WORK_CLOSED_MESSAGE =
  "Đăng ký nhận việc tự do chưa mở hoặc đã đóng.";
const INVALID_STATE_MESSAGE =
  "Task hoặc phân công không ở trạng thái phù hợp để thực hiện thao tác này.";
const REVIEW_MESSAGE =
  "Không thể thay đổi phân công khi task đang trong bước duyệt.";
const RESPONSIBILITY_MESSAGE =
  "Không thể kết thúc người nhận cuối cùng khi task chưa có người nhận khác.";
const VALIDATION_MESSAGE = "Dữ liệu gửi lên không hợp lệ.";
const INVALID_MEMBERS_MESSAGE =
  "Một số người được chọn không còn là thành viên đang hoạt động của team.";
const FORBIDDEN_MESSAGE = "Bạn không có quyền thực hiện thao tác này.";
const NOT_FOUND_MESSAGE = "Không tìm thấy dữ liệu được yêu cầu.";
const UNAUTHENTICATED_MESSAGE =
  "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";

function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (!value.every((item) => typeof item === "string")) return undefined;
  return value as string[];
}

function messageFor(error: TaskApiError): string {
  switch (error.code) {
    case "VERSION_CONFLICT":
      return VERSION_CONFLICT_MESSAGE;
    case "CAPACITY_EXCEEDED":
      return CAPACITY_MESSAGE;
    case "UNIQUE_CONFLICT":
      return UNIQUE_MESSAGE;
    case "OPEN_WORK_TEMPORARILY_FULL":
      return TEMPORARILY_FULL_MESSAGE;
    case "OPEN_WORK_CLOSED":
      return OPEN_WORK_CLOSED_MESSAGE;
    case "INVALID_STATE_TRANSITION":
      return INVALID_STATE_MESSAGE;
    case "ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW":
      return REVIEW_MESSAGE;
    case "RESPONSIBILITY_REQUIRED":
      return RESPONSIBILITY_MESSAGE;
    case "VALIDATION_ERROR": {
      const invalid = readStringArray(error.details.invalidUserIds);
      return invalid && invalid.length > 0
        ? INVALID_MEMBERS_MESSAGE
        : VALIDATION_MESSAGE;
    }
    case "FORBIDDEN":
      return FORBIDDEN_MESSAGE;
    case "NOT_FOUND":
      return NOT_FOUND_MESSAGE;
    case "UNAUTHENTICATED":
      return UNAUTHENTICATED_MESSAGE;
    default:
      break;
  }

  switch (error.status) {
    case 400:
      return VALIDATION_MESSAGE;
    case 401:
      return UNAUTHENTICATED_MESSAGE;
    case 403:
      return FORBIDDEN_MESSAGE;
    case 404:
      return NOT_FOUND_MESSAGE;
    case 409:
      return VERSION_CONFLICT_MESSAGE;
    case 422:
      return INVALID_STATE_MESSAGE;
    default:
      return error.message || FALLBACK_MESSAGE;
  }
}

export function toAssignmentErrorInfo(error: unknown): AssignmentErrorInfo {
  if (error instanceof TaskApiError) {
    const invalidUserIds = readStringArray(error.details.invalidUserIds);
    return {
      status: error.status,
      code: error.code,
      message: messageFor(error),
      fields: error.fields,
      details: error.details,
      ...(invalidUserIds === undefined ? {} : { invalidUserIds }),
    };
  }

  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại.",
    fields: {},
    details: {},
  };
}
