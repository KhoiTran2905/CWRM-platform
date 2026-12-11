import type { DashboardTaskRisk, RiskAlert } from "./contract";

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
