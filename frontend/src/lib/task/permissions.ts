export function canCreateTask(workspaceRole: string | null | undefined): boolean {
  return workspaceRole === "MANAGER";
}

export function canEditTask(
  task: { availableActions?: readonly string[] | null } | null | undefined,
): boolean {
  return Boolean(
    task &&
      Array.isArray(task.availableActions) &&
      task.availableActions.includes("EDIT_TASK"),
  );
}

export function canUpdateRequiredPeople(
  task: { availableActions?: readonly string[] | null } | null | undefined,
): boolean {
  return Boolean(
    task &&
      Array.isArray(task.availableActions) &&
      task.availableActions.includes("UPDATE_REQUIRED_PEOPLE"),
  );
}

const FILTER_LABELS: Record<string, string> = {
  riskLevel: "Mức độ rủi ro",
  responsibleUserId: "Người thực hiện",
  openWorkState: "Trạng thái nhận việc tự do",
  teamId: "Nhóm",
  status: "Trạng thái",
  priority: "Độ ưu tiên",
  assignmentMode: "Hình thức nhận việc",
  accountableUserId: "Người phê duyệt",
  deadlineBefore: "Hạn hoàn thành trước",
  deadlineAfter: "Hạn hoàn thành sau",
};

export function formatUnsupportedFilterNames(filters?: string[]): string[] {
  if (!filters?.length) return [];
  return filters.map((key) => FILTER_LABELS[key] ?? key);
}
