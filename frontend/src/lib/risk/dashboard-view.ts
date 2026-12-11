import type { ChatMessage, CurrentRisk, DashboardTaskRisk, RiskAlert, Snapshot } from "./contract";

export interface RiskBadgePresentation {
  label: string;
  tone: "neutral" | "stale" | "low" | "medium" | "high";
}

const riskLabels = { LOW: "Thấp", MEDIUM: "Trung bình", HIGH: "Cao" } as const;

/**
 * Chuẩn hóa hiển thị trạng thái rủi ro từ Task/Dashboard:
 * - Task DONE với risk = null -> "Không áp dụng (Đã xong)"
 * - Task khác với risk = null -> "Chưa đánh giá" (không suy ra LOW)
 * - risk.isCurrent = false -> "Đánh giá đã cũ"
 * - risk.isCurrent = true -> mức rủi ro hiện hành (+ đánh giá một phần nếu PARTIAL)
 */
export function formatRiskStatus(
  risk: DashboardTaskRisk | null,
  taskStatus?: string,
): RiskBadgePresentation {
  if (!risk) {
    if (taskStatus === "DONE") {
      return { label: "Không áp dụng (Đã xong)", tone: "neutral" };
    }
    return { label: "Chưa đánh giá", tone: "neutral" };
  }
  if (!risk.isCurrent) {
    return { label: "Đánh giá đã cũ", tone: "stale" };
  }
  const suffix = risk.evaluationCoverage === "PARTIAL" ? " · Đánh giá một phần" : "";
  return {
    label: `Rủi ro ${riskLabels[risk.riskLevel].toLowerCase()}${suffix}`,
    tone: risk.riskLevel.toLowerCase() as "low" | "medium" | "high",
  };
}

/**
 * Hiển thị giá trị workload/năng lực: null là "Chưa có dữ liệu", không ép thành 0.
 */
export function formatWorkloadMetric(
  value: number | null | undefined,
  unit: "hours" | "percent",
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Chưa có dữ liệu";
  }
  const formatted = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value);
  return unit === "hours" ? `${formatted} giờ` : `${formatted}%`;
}

export type DashboardPanelState = "loading" | "error" | "empty" | "ready";

/**
 * Phân tách rõ loading, lỗi tải và danh sách rỗng thật (chỉ empty khi không có lỗi và có dữ liệu rỗng).
 */
export function resolveDashboardPanelState<T>(
  data: T | null,
  error: string | null,
  isEmpty: (value: T) => boolean,
): DashboardPanelState {
  if (error) return "error";
  if (!data) return "loading";
  return isEmpty(data) ? "empty" : "ready";
}

export interface AlertRootCauseGroup {
  key: string;
  groupKey: string | null;
  items: RiskAlert[];
}

/**
 * Nhóm cảnh báo theo groupKey (nguyên nhân gốc) theo thứ tự xuất hiện,
 * vẫn giữ nguyên từng bản ghi alert riêng để thao tác đọc/mở công việc.
 */
export function groupAlertsByRootCause(alerts: RiskAlert[]): AlertRootCauseGroup[] {
  const groups = new Map<string, AlertRootCauseGroup>();
  for (const item of alerts) {
    const normalized = item.groupKey?.trim() || null;
    const mapKey = normalized ? `group:${normalized}` : `single:${item.id}`;
    const existing = groups.get(mapKey);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.set(mapKey, { key: mapKey, groupKey: normalized, items: [item] });
    }
  }
  return [...groups.values()];
}

/**
 * Chủ thread còn quyền vẫn được xóa hội thoại ngay cả khi Risk đã cũ (contextReady = false).
 */
export function canDeletePrivateThread(state: {
  hasThreadId: boolean;
  denied: boolean;
  busy: boolean;
  processing: boolean;
}): boolean {
  return state.hasThreadId && !state.denied && !state.busy && !state.processing;
}

const evidenceNumberFormatter = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 2,
});

/**
 * Định dạng giá trị bằng chứng đánh giá rủi ro; làm tròn số tối đa 2 chữ số thập phân.
 */
export function formatEvidenceValue(
  value: string | number | boolean | null,
  unit: string | null,
): string {
  if (value === null) return "Chưa có dữ liệu";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  const formatted = typeof value === "number" ? evidenceNumberFormatter.format(value) : value;
  const suffix = unit === "hours" ? " giờ" : unit === "percent" ? "%" : "";
  return `${formatted}${suffix}`;
}

/**
 * Phân biệt tin nhắn FAILED trống nội dung với tin nhắn bị ẩn do mất quyền ngữ cảnh.
 */
export function formatChatMessageText(
  message: Pick<ChatMessage, "status" | "content">,
): string {
  if (message.content) return message.content;
  if (message.status === "FAILED") {
    return "Trợ lý chưa trả lời được lượt này. Bạn có thể thử lại hoặc đặt câu hỏi khác.";
  }
  return "Nội dung không còn được phép hiển thị trong ngữ cảnh hiện tại.";
}

/**
 * Chỉ cung cấp snapshot để gắn liên kết #risk-evidence-* khi bản đánh giá còn hiệu lực và không lỗi.
 */
export function activeCitationSnapshot(current: CurrentRisk | null): Snapshot | null {
  return current?.isCurrent && current.snapshot && !current.evaluationError
    ? current.snapshot
    : null;
}
