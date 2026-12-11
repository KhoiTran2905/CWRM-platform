export function membershipFailure(error: { code?: string; message?: string; details?: Record<string, unknown> }) {
  const key = error.code === "RESPONSIBILITY_REQUIRED" ? "lastResponsibleTaskIds" : error.code === "ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW" ? "taskIds" : null;
  const values = key ? error.details?.[key] : null;
  const taskIds = Array.isArray(values) ? [...new Set(values.filter((v): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)))] : [];
  const message = error.code === "RESPONSIBILITY_REQUIRED" ? "Chưa thể gỡ thành viên vì đây là người thực hiện cuối cùng của công việc chưa hoàn thành. Hãy bố trí người thay thế trước."
    : error.code === "ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW" ? "Chưa thể thay đổi thành viên khi công việc liên quan đang chờ nghiệm thu."
    : error.message ?? "Không gỡ được thành viên. Vui lòng thử lại.";
  return { message, taskIds };
}
