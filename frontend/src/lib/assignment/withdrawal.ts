import { TaskApiError } from "@/lib/task/errors";
export type WithdrawalStatus =
  "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export interface Withdrawal {
  id: string;
  assignmentId: string;
  taskId: string;
  taskTitle: string;
  requesterUserId: string;
  requesterDisplayName: string;
  reason: string;
  status: WithdrawalStatus;
  version: number;
  decisionReason: string | null;
  decidedAt: string | null;
}
export type WithdrawalAction =
  "request" | "replacement" | "cancel" | "approve" | "reject";
export function validateWithdrawal(value: unknown): Withdrawal {
  const b = value as Record<string, unknown> | null;
  if (
    !b ||
    typeof b !== "object" ||
    Array.isArray(b) ||
    ![
      "id",
      "assignmentId",
      "taskId",
      "taskTitle",
      "requesterUserId",
      "requesterDisplayName",
      "reason",
    ].every((k) => typeof b[k] === "string") ||
    !["PENDING", "APPROVED", "REJECTED", "CANCELLED"].includes(
      String(b.status),
    ) ||
    !Number.isSafeInteger(b.version) ||
    Number(b.version) < 1 ||
    !(b.decisionReason === null || typeof b.decisionReason === "string") ||
    !(b.decidedAt === null || typeof b.decidedAt === "string")
  ) {
    throw new TaskApiError(
      502,
      "INVALID_API_RESPONSE",
      "Không đọc được thông tin yêu cầu xin rút. Vui lòng tải lại.",
    );
  }
  return b as unknown as Withdrawal;
}
export function withdrawalPayload(
  action: WithdrawalAction,
  input: unknown,
): Record<string, unknown> {
  const invalid = () => {
    throw new TaskApiError(
      400,
      "VALIDATION_ERROR",
      "Kiểm tra phiên bản, người thay thế và lý do.",
    );
  };
  if (!input || typeof input !== "object" || Array.isArray(input))
    return invalid();
  const b = input as Record<string, unknown>;
  const allowed =
    action === "replacement"
      ? ["expectedVersion", "reason", "replacementUserId", "taskRoleId"]
      : action === "request"
        ? ["expectedVersion", "reason"]
        : action === "cancel"
          ? ["expectedVersion"]
          : ["expectedVersion", "decisionReason"];
  if (
    Object.keys(b).some((k) => !allowed.includes(k)) ||
    !Number.isSafeInteger(b.expectedVersion) ||
    Number(b.expectedVersion) < 1
  )
    return invalid();
  const result: Record<string, unknown> = {
    expectedVersion: b.expectedVersion,
  };
  const reasonKey =
    action === "request" || action === "replacement"
      ? "reason"
      : "decisionReason";
  if (b[reasonKey] !== undefined) {
    if (typeof b[reasonKey] !== "string") return invalid();
    const reason = (b[reasonKey] as string).trim();
    if (!reason || Array.from(reason).length > 10000) return invalid();
    result[reasonKey] = reason;
  } else if (
    action === "request" ||
    action === "replacement" ||
    action === "reject"
  )
    return invalid();
  const uuid = (v: unknown) =>
    typeof v === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
  if (action === "replacement") {
    if (!uuid(b.replacementUserId)) return invalid();
    result.replacementUserId = b.replacementUserId;
    if (b.taskRoleId !== undefined) {
      if (b.taskRoleId !== null && !uuid(b.taskRoleId)) return invalid();
      result.taskRoleId = b.taskRoleId;
    }
  }
  return result;
}

export interface PendingWithdrawal { id: string; assignmentId: string; version: number }
export function pendingWithdrawalMetadata(value: unknown): PendingWithdrawal | null {
  if (value === null || value === undefined) return null;
  const b = value as Partial<PendingWithdrawal>;
  const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  if (!b || typeof b !== "object" || Array.isArray(b) || !uuid(b.id) || !uuid(b.assignmentId) || !Number.isSafeInteger(b.version) || Number(b.version) < 1)
    throw new TaskApiError(502, "INVALID_API_RESPONSE", "Không đọc được yêu cầu xin rút mới nhất. Vui lòng tải lại.");
  return { id: b.id!, assignmentId: b.assignmentId!, version: b.version! };
}
