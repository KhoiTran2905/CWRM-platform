import { TaskApiError } from "@/lib/task/errors";
import { validatePage } from "@/lib/assignment/pagination";
import type { ChatMessage, ChatTurn, CurrentRisk, DashboardTask, DashboardTaskRisk, Evidence, ManagerDashboard, MyWorkDashboard, OverloadedMember, RiskAlert, Snapshot, ThreadInfo, ThreadView, WorkloadHorizon } from "./contract";
export const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function invalid(): never { throw new TaskApiError(502, "INVALID_API_RESPONSE", "Dữ liệu rủi ro hoặc hội thoại không hợp lệ. Vui lòng tải lại."); }
function object(v: unknown): Record<string, unknown> { if (!v || typeof v !== "object" || Array.isArray(v)) invalid(); return v as Record<string, unknown>; }
function string(v: unknown): string { if (typeof v !== "string") invalid(); return v; }
function id(v: unknown): string { if (!uuid(v)) invalid(); return v; }
function optionalString(v: unknown): string | null { return v == null ? null : string(v); }
function boolean(v: unknown): boolean { if (typeof v !== "boolean") invalid(); return v; }
function integer(v: unknown, max = Number.MAX_SAFE_INTEGER): number { if (!Number.isSafeInteger(v) || Number(v) < 0 || Number(v) > max) invalid(); return v as number; }
function date(v: unknown): string { const s = string(v); if (!Number.isFinite(Date.parse(s))) invalid(); return s; }
function enumeration<T extends string>(v: unknown, values: readonly T[]): T { if (!values.includes(v as T)) invalid(); return v as T; }
function array<T>(v: unknown, read: (v: unknown) => T, max = 10000): T[] { if (!Array.isArray(v) || v.length > max) invalid(); return v.map(read); }
const level = (v: unknown) => enumeration(v, ["LOW", "MEDIUM", "HIGH"] as const);
const rule = (v: unknown) => { const s = string(v); if (!/^R(0[1-9]|1[0-3])$/.test(s)) invalid(); return s; };
export function snapshot(v: unknown, taskId?: string): Snapshot {
 const b = object(v); if (taskId && b.taskId !== taskId) invalid();
 return { id: id(b.id), taskId: id(b.taskId), riskLevel: level(b.riskLevel), baseLevel: level(b.baseLevel), evaluatedAt: date(b.evaluatedAt), ruleVersion: string(b.ruleVersion), triggeredRules: array(b.triggeredRules, rule, 13), evaluationCoverage: enumeration(b.evaluationCoverage, ["COMPLETE", "PARTIAL"] as const),
 notEvaluated: array(b.notEvaluated, v => { const g = object(v); return { ruleId: rule(g.ruleId), reasonCode: enumeration(g.reasonCode, ["CAPACITY_NOT_DECLARED", "CAPACITY_NOT_APPROVED", "CAPACITY_ZERO", "REMAINING_EFFORT_MISSING"] as const), message: string(g.message) }; }),
 evidence: array(b.evidence, v => { const e = object(v); if (e.value !== null && !["string", "number", "boolean"].includes(typeof e.value)) invalid(); if (typeof e.value === "number" && !Number.isFinite(e.value)) invalid(); return { id: string(e.id), source: enumeration(e.source, ["task", "evaluation", "rule", "impact"] as const), ruleId: e.ruleId == null ? null : rule(e.ruleId), field: string(e.field), value: e.value as Evidence["value"], unit: optionalString(e.unit), groupId: optionalString(e.groupId) }; }) };
}
export function currentRisk(v: unknown, taskId: string): CurrentRisk {
 const b = object(v); const result = { snapshot: b.snapshot == null ? null : snapshot(b.snapshot, taskId), isCurrent: boolean(b.isCurrent), evaluationError: b.evaluationError === null ? null : enumeration(b.evaluationError, ["RISK_INPUT_INVALID", "RISK_EVALUATION_FAILED"] as const) };
 if (result.isCurrent && (!result.snapshot || result.evaluationError)) invalid();
 return result;
}
function threadInfo(v: unknown): ThreadInfo { const b = object(v); const result = { id: b.id === null ? null : id(b.id), messageCount: integer(b.messageCount, 50), lastMessageAt: b.lastMessageAt === null ? null : date(b.lastMessageAt), expiresAt: b.expiresAt === null ? null : date(b.expiresAt), processing: boolean(b.processing) }; if (result.id === null && result.messageCount !== 0) invalid(); return result; }
function message(v: unknown): ChatMessage {
 const b = object(v); const role = enumeration(b.role, ["USER", "ASSISTANT"] as const); const status = role === "USER" ? null : enumeration(b.status, ["SUCCESS", "FAILED"] as const); const content = string(b.content);
 const errorCode = optionalString(b.errorCode); if (status === "FAILED" && !errorCode) invalid();
 // An empty assistant body is the backend's redaction: do not retain auxiliary content.
 return { id: id(b.id), role, status, content, errorCode, createdAt: date(b.createdAt), evidenceRefs: role === "ASSISTANT" && content && b.evidenceRefs !== undefined ? array(b.evidenceRefs, v => { const e = object(v); return { snapshotId: id(e.snapshotId), evidenceId: string(e.evidenceId) }; }) : [], suggestions: role === "ASSISTANT" && content && b.suggestions !== undefined ? array(b.suggestions, v => { const s = object(v); return { title: string(s.title), description: string(s.description) }; }, 3) : [] };
}
export function threadView(v: unknown): ThreadView { const b = object(v); const thread = threadInfo(b.thread); const messages = array(b.messages, message, 50); if (thread.messageCount !== messages.length || new Set(messages.map(m => m.id)).size !== messages.length) invalid(); return { thread, messages }; }
export function chatTurn(v: unknown): ChatTurn { const b = object(v); const result = { userMessage: message(b.userMessage), assistantMessage: message(b.assistantMessage), thread: threadInfo(b.thread) }; if (result.userMessage.role !== "USER" || result.assistantMessage.role !== "ASSISTANT" || result.assistantMessage.status !== "SUCCESS") invalid(); return result; }
export function chatPayload(v: unknown): { content: string; clientMessageId: string } {
 const bad = (): never => { throw new TaskApiError(400, "VALIDATION_ERROR", "Nhập câu hỏi từ 1 đến 2.000 ký tự và mã lượt gửi hợp lệ."); };
 if (!v || typeof v !== "object" || Array.isArray(v)) return bad(); const b = v as Record<string, unknown>;
 if (Object.keys(b).some(k => !["content", "clientMessageId"].includes(k)) || typeof b.content !== "string" || !b.content.trim() || b.content.includes("\0") || Array.from(b.content).length > 2000 || !uuid(b.clientMessageId)) return bad();
 // Preserve the exact body for clientMessageId replay, including leading/trailing spaces.
 return { content: b.content, clientMessageId: b.clientMessageId };
}
export function alert(v: unknown): RiskAlert { const b = object(v); return { id: id(b.id), taskId: b.taskId === null ? null : id(b.taskId), milestoneId: b.milestoneId === null ? null : id(b.milestoneId), taskTitle: optionalString(b.taskTitle), milestoneName: optionalString(b.milestoneName), type: enumeration(b.type, ["RISK", "EARLY_DEPENDENCY", "MILESTONE_CONFIRMATION"] as const), riskLevel: b.riskLevel === null ? null : level(b.riskLevel), status: enumeration(b.status, ["OPEN", "RESOLVED"] as const), openedAt: date(b.openedAt), unread: boolean(b.unread), groupKey: optionalString(b.groupKey) }; }
export function chatFailure(error: unknown): { denied: boolean; stale: boolean; busy: boolean; rejected: boolean; contextUnavailable: boolean; savedFailure: boolean; retryable: boolean; text: string } {
 const e = error instanceof TaskApiError ? error : null; const code = e?.code ?? "API_UNAVAILABLE";
 const denied = Boolean(e && [401, 403, 404].includes(e.status)); const busy = code === "AI_TURN_IN_PROGRESS";
 const stale = e?.status === 409 && !busy;
 const unavailable = e?.status === 404;
 const providerFailure = ["AI_TIMEOUT", "AI_QUOTA_EXCEEDED", "AI_PROVIDER_ERROR", "AI_OUTPUT_INVALID"].includes(code);
 return { denied, stale, busy, rejected: e?.status === 400 || e?.status === 422, contextUnavailable: code === "AI_CONTEXT_UNAVAILABLE", savedFailure: providerFailure && uuid(e?.details.messageId), retryable: e?.details.retryable === true, text: unavailable ? "Hội thoại trợ lý AI hiện chưa khả dụng hoặc không tìm thấy công việc." : denied ? "Bạn không còn quyền truy cập hội thoại này." : stale ? "Ngữ cảnh đã thay đổi. Hãy tải lại dữ liệu trước khi tiếp tục." : busy ? "Một lượt trả lời đang được xử lý. Hãy tải lại hội thoại sau." : code === "AI_CONTEXT_UNAVAILABLE" ? "Chưa có ngữ cảnh rủi ro phù hợp để trả lời." : providerFailure ? "Trợ lý chưa trả lời được. Bạn có thể kiểm tra hội thoại và thử lại." : "Không tải hoặc gửi được hội thoại. Vui lòng thử lại." };
}
function nullableNumber(v: unknown): number | null { if (v === null || v === undefined) return null; if (typeof v !== "number" || !Number.isFinite(v)) invalid(); return v; }
function finiteNumber(v: unknown): number { if (typeof v !== "number" || !Number.isFinite(v)) invalid(); return v; }
function dashboardTaskRisk(v: unknown): DashboardTaskRisk | null {
 if (v === null || v === undefined) return null;
 const b = object(v);
 return { riskLevel: level(b.riskLevel), isCurrent: boolean(b.isCurrent), evaluatedAt: date(b.evaluatedAt), evaluationCoverage: enumeration(b.evaluationCoverage, ["COMPLETE", "PARTIAL"] as const) };
}
function dashboardTask(v: unknown): DashboardTask {
 const b = object(v);
 return { id: id(b.id), title: string(b.title), teamName: string(b.teamName), status: string(b.status), risk: dashboardTaskRisk(b.risk) };
}
function integerRecord(v: unknown): Record<string, number> {
 const b = object(v);
 const out: Record<string, number> = {};
 for (const [k, raw] of Object.entries(b)) out[k] = integer(raw);
 return out;
}
function overloadedMember(v: unknown): OverloadedMember {
 const b = object(v);
 return { subjectUserId: id(b.subjectUserId), displayName: string(b.displayName), horizonAt: date(b.horizonAt), workloadRatioPercent: finiteNumber(b.workloadRatioPercent), affectedTaskCount: integer(b.affectedTaskCount) };
}
function workloadHorizon(v: unknown): WorkloadHorizon {
 const b = object(v);
 return { horizonAt: date(b.horizonAt), approvedWeeklyHours: nullableNumber(b.approvedWeeklyHours), availableHours: nullableNumber(b.availableHours), cumulativeRemainingHours: nullableNumber(b.cumulativeRemainingHours), workloadRatioPercent: nullableNumber(b.workloadRatioPercent) };
}
export function managerDashboard(v: unknown, expectedPage?: number, expectedPageSize?: number): ManagerDashboard {
 const b = object(v);
 const riskCounts = object(b.countsByRiskLevel);
 const paged = validatePage({ items: b.tasks, page: b.page, pageSize: b.pageSize, total: b.total }, expectedPage, expectedPageSize);
 return {
  countsByStatus: integerRecord(b.countsByStatus),
  countsByRiskLevel: { LOW: integer(riskCounts.LOW), MEDIUM: integer(riskCounts.MEDIUM), HIGH: integer(riskCounts.HIGH) },
  riskNotCurrentTaskCount: integer(b.riskNotCurrentTaskCount),
  partialCoverageTaskCount: integer(b.partialCoverageTaskCount),
  overloadedMembers: array(b.overloadedMembers, overloadedMember),
  milestoneReadyCount: integer(b.milestoneReadyCount),
  pendingWithdrawalRequestCount: integer(b.pendingWithdrawalRequestCount),
  pendingCapacityApprovalCount: integer(b.pendingCapacityApprovalCount),
  pendingOpenWorkRequestCount: integer(b.pendingOpenWorkRequestCount),
  awaitingReviewCount: integer(b.awaitingReviewCount),
  tasks: paged.items.map(dashboardTask),
  page: paged.page,
  pageSize: paged.pageSize,
  total: paged.total,
 };
}
export function myWorkDashboard(v: unknown, expectedPage?: number, expectedPageSize?: number): MyWorkDashboard {
 const b = object(v);
 const myTasks = validatePage(b.myTasks, expectedPage, expectedPageSize);
 const workload = object(b.myWorkload);
 const cap = workload.capacity == null ? null : object(workload.capacity);
 const counts = object(b.counts);
 return {
  myTasks: { ...myTasks, items: myTasks.items.map(dashboardTask) },
  tasksAwaitingMyConfirmation: array(b.tasksAwaitingMyConfirmation, dashboardTask),
  myWorkload: {
   capacity: cap ? { status: optionalString(cap.status), declaredWeeklyHours: nullableNumber(cap.declaredWeeklyHours), approvedWeeklyHours: nullableNumber(cap.approvedWeeklyHours) } : null,
   r09Horizons: array(workload.r09Horizons, workloadHorizon),
  },
  counts: {
   myTasks: integer(counts.myTasks),
   pendingDirectAssignments: integer(counts.pendingDirectAssignments),
   myOpenWorkRequests: integer(counts.myOpenWorkRequests),
   tasksAwaitingMyConfirmation: integer(counts.tasksAwaitingMyConfirmation),
  },
 };
}
