import type { RiskLevel } from "@/lib/task/contract";
export interface Evidence { id: string; source: string; ruleId: string | null; field: string; value: string | number | boolean | null; unit: string | null; groupId: string | null }
export interface EvaluationGap { ruleId: string; reasonCode: string; message: string }
export interface Snapshot { id: string; taskId: string; riskLevel: RiskLevel; baseLevel: RiskLevel; evaluatedAt: string; ruleVersion: string; triggeredRules: string[]; evaluationCoverage: "COMPLETE" | "PARTIAL"; notEvaluated: EvaluationGap[]; evidence: Evidence[] }
export interface CurrentRisk { snapshot: Snapshot | null; isCurrent: boolean; evaluationError: "RISK_INPUT_INVALID" | "RISK_EVALUATION_FAILED" | null }
export interface ThreadInfo { id: string | null; messageCount: number; lastMessageAt: string | null; expiresAt: string | null; processing: boolean }
export interface ChatMessage { id: string; role: "USER" | "ASSISTANT"; content: string; createdAt: string; status: "SUCCESS" | "FAILED" | null; errorCode: string | null; evidenceRefs: Array<{snapshotId: string; evidenceId: string}>; suggestions: Array<{title: string; description: string}> }
export interface ThreadView { thread: ThreadInfo; messages: ChatMessage[] }
export interface ChatTurn { userMessage: ChatMessage; assistantMessage: ChatMessage; thread: ThreadInfo }
export interface RiskAlert { id: string; taskId: string | null; milestoneId: string | null; taskTitle: string | null; milestoneName: string | null; type: "RISK" | "EARLY_DEPENDENCY" | "MILESTONE_CONFIRMATION"; riskLevel: RiskLevel | null; status: "OPEN" | "RESOLVED"; openedAt: string; unread: boolean; groupKey: string | null }
export interface Page<T> { items: T[]; page: number; pageSize: number; total: number }
export interface DashboardTaskRisk { riskLevel: RiskLevel; isCurrent: boolean; evaluatedAt: string; evaluationCoverage: "COMPLETE" | "PARTIAL" }
export interface DashboardTask { id: string; title: string; teamName: string; status: string; risk: DashboardTaskRisk | null }
export interface OverloadedMember { subjectUserId: string; displayName: string; horizonAt: string; workloadRatioPercent: number; affectedTaskCount: number }
export interface ManagerDashboard {
  countsByStatus: Record<string, number>;
  countsByRiskLevel: Record<RiskLevel, number>;
  riskNotCurrentTaskCount: number;
  partialCoverageTaskCount: number;
  overloadedMembers: OverloadedMember[];
  milestoneReadyCount: number;
  pendingWithdrawalRequestCount: number;
  pendingCapacityApprovalCount: number;
  pendingOpenWorkRequestCount: number;
  awaitingReviewCount: number;
  tasks: DashboardTask[];
  page: number;
  pageSize: number;
  total: number;
}
export interface WorkloadHorizon {
  horizonAt: string;
  approvedWeeklyHours: number | null;
  availableHours: number | null;
  cumulativeRemainingHours: number | null;
  workloadRatioPercent: number | null;
}
export interface MyWorkloadSummary {
  capacity: {
    status: string | null;
    declaredWeeklyHours: number | null;
    approvedWeeklyHours: number | null;
  } | null;
  r09Horizons: WorkloadHorizon[];
}
export interface MyWorkDashboard {
  myTasks: Page<DashboardTask>;
  tasksAwaitingMyConfirmation: DashboardTask[];
  myWorkload: MyWorkloadSummary;
  counts: {
    myTasks: number;
    pendingDirectAssignments: number;
    myOpenWorkRequests: number;
    tasksAwaitingMyConfirmation: number;
  };
}
