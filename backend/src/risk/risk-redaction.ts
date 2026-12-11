import { isUUID } from 'class-validator';

export interface RiskViewer {
  userId: string;
  isManager: boolean;
}

interface EvidenceLike {
  ruleId: string | null;
  groupKey: string | null;
  field: string;
  value: unknown;
}

/** Trường workload gắn với một người: thiếu nhóm/người thì không được rơi về khóa task (C46-P3B-R02). */
const PRIVATE_WORKLOAD_FIELDS = new Set([
  'subjectUserId',
  'approvedWeeklyHours',
  'availableHours',
  'cumulativeRemainingHours',
]);

/**
 * Evidence R09 của R khác: Member chỉ thấy các trường tổng hợp trong danh sách này (mốc, thời gian còn lại, tỷ lệ,
 * ngưỡng). Dùng allowlist để trường mới của engine mặc định bị ẩn.
 */
const AGGREGATE_WORKLOAD_FIELDS = new Set([
  'horizonAt',
  'remainingContinuousHoursToDeadline',
  'workloadRatioPercent',
  'mediumThresholdPercent',
  'highThresholdPercent',
]);

/**
 * Khóa visibility opaque do server sở hữu, ổn định qua giá trị, task version và snapshot (AiContextPort).
 * Tiền tố v1 giữ nghĩa cố định; đổi nghĩa thì đổi tiền tố, không mở rộng khóa cũ.
 */
export const visibilityKeys = {
  task: (taskId: string) => `v1:task:${taskId}`,
  workload: (taskId: string, subjectUserId: string) =>
    `v1:workload:${taskId}:${subjectUserId.toLowerCase()}`,
  workloadAggregate: (taskId: string) => `v1:workload-aggregate:${taskId}`,
  /** Workload không xác định được người: chỉ Manager. */
  workloadUnscoped: (taskId: string) => `v1:workload-unscoped:${taskId}`,
};

/** Lọc evidence theo người xem (Architecture §4, openapi getCurrentTaskRisk) và gắn khóa visibility. */
export function redactEvidence<T extends EvidenceLike>(
  taskId: string,
  rows: readonly T[],
  viewer: RiskViewer,
): (T & { visibilityKey: string })[] {
  // null: nhóm có subject sai định dạng hoặc mâu thuẫn; marker hợp lệ đến sau không khôi phục được (C53-RV01).
  const subjects = new Map<string, string | null>();
  for (const { ruleId, field, groupKey, value } of rows) {
    if (ruleId !== 'R09' || field !== 'subjectUserId' || !groupKey) continue;
    const subject =
      typeof value === 'string' && isUUID(value, 'all')
        ? value.toLowerCase()
        : null;
    const previous = subjects.get(groupKey);
    subjects.set(
      groupKey,
      previous === undefined || previous === subject ? subject : null,
    );
  }
  const viewerId = viewer.userId.toLowerCase();
  return rows.flatMap((row) => {
    const workload =
      row.ruleId === 'R09' || PRIVATE_WORKLOAD_FIELDS.has(row.field);
    if (!workload)
      return [{ ...row, visibilityKey: visibilityKeys.task(taskId) }];
    const subject =
      row.ruleId === 'R09' && row.groupKey
        ? subjects.get(row.groupKey)
        : undefined;
    // Fail-closed: không xác định được người thì chỉ Manager thấy, dưới khóa riêng của Manager.
    if (subject == null)
      return viewer.isManager
        ? [{ ...row, visibilityKey: visibilityKeys.workloadUnscoped(taskId) }]
        : [];
    if (viewer.isManager || subject === viewerId)
      return [
        { ...row, visibilityKey: visibilityKeys.workload(taskId, subject) },
      ];
    if (!AGGREGATE_WORKLOAD_FIELDS.has(row.field)) return [];
    return [
      { ...row, visibilityKey: visibilityKeys.workloadAggregate(taskId) },
    ];
  });
}

export function redactGapSubject(
  subjectUserId: string | null,
  viewer: RiskViewer,
): string | null {
  return viewer.isManager || subjectUserId === viewer.userId
    ? subjectUserId
    : null;
}
