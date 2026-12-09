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

/**
 * Evidence R09 của R khác: Member chỉ còn số tổng hợp (mốc, thời gian còn lại, tỷ lệ, ngưỡng),
 * bỏ user ID và các giá trị cho phép suy ra capacity/remaining của người đó.
 */
const PRIVATE_WORKLOAD_FIELDS = new Set([
  'subjectUserId',
  'approvedWeeklyHours',
  'availableHours',
  'cumulativeRemainingHours',
]);

/**
 * Khóa visibility opaque do server sở hữu, ổn định qua giá trị, task version và snapshot (AiContextPort).
 * Tiền tố v1 giữ nghĩa cố định; đổi nghĩa thì đổi tiền tố, không mở rộng khóa cũ.
 */
export const visibilityKeys = {
  task: (taskId: string) => `v1:task:${taskId}`,
  workload: (taskId: string, subjectUserId: string) =>
    `v1:workload:${taskId}:${subjectUserId}`,
  workloadAggregate: (taskId: string) => `v1:workload-aggregate:${taskId}`,
};

/** Lọc evidence theo người xem (Architecture §4, openapi getCurrentTaskRisk) và gắn khóa visibility. */
export function redactEvidence<T extends EvidenceLike>(
  taskId: string,
  rows: readonly T[],
  viewer: RiskViewer,
): (T & { visibilityKey: string })[] {
  const subjects = new Map<string, string>();
  for (const row of rows)
    if (row.ruleId === 'R09' && row.field === 'subjectUserId' && row.groupKey)
      subjects.set(row.groupKey, String(row.value));
  return rows.flatMap((row) => {
    const subject = row.groupKey ? subjects.get(row.groupKey) : undefined;
    if (row.ruleId !== 'R09' || subject === undefined)
      return [{ ...row, visibilityKey: visibilityKeys.task(taskId) }];
    if (viewer.isManager || subject === viewer.userId)
      return [
        { ...row, visibilityKey: visibilityKeys.workload(taskId, subject) },
      ];
    if (PRIVATE_WORKLOAD_FIELDS.has(row.field)) return [];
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
