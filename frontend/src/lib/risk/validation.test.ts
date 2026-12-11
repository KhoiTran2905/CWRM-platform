import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { TaskApiError } from "@/lib/task/errors";
import { alert, chatFailure, chatPayload, chatTurn, currentRisk, managerDashboard, myWorkDashboard, snapshot, threadView } from "./validation";
import { activeCitationSnapshot, canDeletePrivateThread, formatChatMessageText, formatEvidenceValue, formatRiskStatus, formatWorkloadMetric, groupAlertsByRootCause, resolveDashboardPanelState } from "./dashboard-view";
const taskId = "11111111-1111-4111-8111-111111111111", snapshotId = "22222222-2222-4222-8222-222222222222", id = "33333333-3333-4333-8333-333333333333";
const at = "2026-12-09T00:00:00.000Z";
function rawSnapshot() { return { id: snapshotId, taskId, riskLevel: "LOW", baseLevel: "LOW", evaluatedAt: at, ruleVersion: "2.0.0", triggeredRules: [], evaluationCoverage: "COMPLETE", notEvaluated: [], evidence: [] }; }
const info = { id, messageCount: 0, lastMessageAt: at, expiresAt: "2027-03-09T00:00:00Z", processing: false };
const user = { id: taskId, role: "USER", content: "Câu hỏi", createdAt: at, status: null };
const assistant = { id: snapshotId, role: "ASSISTANT", content: "Phản hồi", createdAt: at, status: "SUCCESS" };
test("No snapshot, stale snapshot and failed evaluation do not become current LOW", () => {
 assert.equal(currentRisk({ isCurrent: false, evaluationError: null }, taskId).snapshot, null);
 assert.equal(currentRisk({ snapshot: rawSnapshot(), isCurrent: false, evaluationError: "RISK_EVALUATION_FAILED" }, taskId).isCurrent, false);
 for (const body of [{ isCurrent: true, evaluationError: null }, { snapshot: rawSnapshot(), isCurrent: true, evaluationError: "RISK_EVALUATION_FAILED" }]) assert.throws(() => currentRisk(body, taskId));
});
test("Snapshots reject another task, invalid levels, invalid dates and object evidence", () => {
 assert.throws(() => snapshot(rawSnapshot(), id));
 for (const patch of [{ riskLevel: null }, { riskLevel: "UNKNOWN" }, { evaluatedAt: "bad" }, { evidence: [{ id: "e", source: "task", field: "x", value: { secret: true } }] }]) assert.throws(() => snapshot({ ...rawSnapshot(), ...patch }, taskId));
});
test("PARTIAL coverage stays independent of risk and drops unknown identification fields", () => {
 const s = snapshot({ ...rawSnapshot(), evaluationCoverage: "PARTIAL", notEvaluated: [{ ruleId: "R09", reasonCode: "CAPACITY_ZERO", message: "Định mức bằng 0", subjectUserId: id, hiddenName: "private" }], evidence: [{ id: "e", source: "evaluation", ruleId: "R09", field: "availableHours", value: 0, groupId: "opaque/a:1", otherUser: "private" }] }, taskId);
 assert.equal(s.riskLevel, "LOW"); assert.equal(s.evaluationCoverage, "PARTIAL"); assert.equal(s.evidence[0].value, 0); assert.equal(s.evidence[0].groupId, "opaque/a:1"); assert.equal(JSON.stringify(s).includes("private"), false);
});
test("Chat request preserves exact content for dedup; rejects whitespace, NUL and extra context", () => {
 assert.deepEqual(chatPayload({ content: "  Câu hỏi có dấu  ", clientMessageId: id }), { content: "  Câu hỏi có dấu  ", clientMessageId: id });
 for (const body of [{ content: " ", clientMessageId: id }, { content: "a\0b", clientMessageId: id }, { content: "x", clientMessageId: "bad" }, { content: "x", clientMessageId: id, history: [] }, { content: "x", clientMessageId: id, snapshotId }]) assert.throws(() => chatPayload(body));
});
test("Chat request counts 2000 Unicode code points, not UTF-16 units", () => {
 assert.equal(Array.from(chatPayload({ content: "😀".repeat(2000), clientMessageId: id }).content).length, 2000);
 assert.throws(() => chatPayload({ content: "😀".repeat(2001), clientMessageId: id }));
});
test("Thread validates the 50 message cap, counts, duplicate IDs and processing flag", () => {
 assert.equal(threadView({ thread: info, messages: [] }).messages.length, 0);
 for (const body of [{ thread: { ...info, messageCount: 51 }, messages: [] }, { thread: { ...info, messageCount: 1 }, messages: [] }, { thread: { ...info, processing: undefined }, messages: [] }, { thread: { ...info, messageCount: 2 }, messages: [user, user] }]) assert.throws(() => threadView(body));
});
test("Redacted assistant drops suggestions/references; provider metadata never reaches UI model", () => {
 const result = threadView({ thread: { ...info, messageCount: 1 }, messages: [{ ...assistant, content: "", suggestions: [{ title: "private", description: "private" }], evidenceRefs: [{ snapshotId, evidenceId: "secret" }], provider: "private" }] });
 assert.deepEqual(result.messages[0].suggestions, []); assert.deepEqual(result.messages[0].evidenceRefs, []); assert.equal(JSON.stringify(result).includes("private"), false);
});
test("FAILED assistant needs an errorCode and cannot masquerade as a successful turn", () => {
 assert.throws(() => threadView({ thread: { ...info, messageCount: 1 }, messages: [{ ...assistant, status: "FAILED" }] }));
 assert.throws(() => chatTurn({ thread: { ...info, messageCount: 2 }, userMessage: user, assistantMessage: { ...assistant, status: "FAILED", errorCode: "AI_TIMEOUT" } }));
});
test("403/409 never expose backend fallback or raw error details; 404 uses neutral unavailable text", () => {
 for (const status of [401,403,404,409]) { const f = chatFailure(new TaskApiError(status, "AI_CONTEXT_CHANGED", "secret", { fallbackExplanation: "secret", messageId: id })); assert.equal(JSON.stringify(f).includes("secret"), false); assert.equal(status === 409 ? f.stale : f.denied, true); assert.equal(f.savedFailure, false); }
 assert.equal(chatFailure(new TaskApiError(403, "FORBIDDEN", "forbidden")).text, "Bạn không còn quyền truy cập hội thoại này.");
 assert.equal(chatFailure(new TaskApiError(404, "NOT_FOUND", "not found")).text, "Hội thoại trợ lý AI hiện chưa khả dụng hoặc không tìm thấy công việc.");
});
test("Only a confirmed provider failure is a saved FAILED turn; network uncertainty preserves replay", () => {
 assert.equal(chatFailure(new TaskApiError(503, "AI_TIMEOUT", "error", { retryable: true, messageId: id })).savedFailure, true);
 assert.equal(chatFailure(new TaskApiError(503, "API_UNAVAILABLE", "error")).savedFailure, false);
 assert.equal(chatFailure(new TaskApiError(503, "AI_TIMEOUT", "error", { messageId: "invalid" })).savedFailure, false);
 const f = chatFailure(new TaskApiError(409, "AI_TURN_IN_PROGRESS", "busy")); assert.equal(f.busy, true); assert.equal(f.stale, false);
});

test("Confirmed 400/422 rejection is not uncertain transport; context unavailable requests refresh", () => {
 const context = chatFailure(new TaskApiError(422, "AI_CONTEXT_UNAVAILABLE", "not ready"));
 assert.equal(context.rejected, true); assert.equal(context.contextUnavailable, true); assert.equal(context.savedFailure, false);
 const validation = chatFailure(new TaskApiError(400, "VALIDATION_ERROR", "bad"));
 assert.equal(validation.rejected, true); assert.equal(validation.contextUnavailable, false);
});

test("managerDashboard validates PR #31 contract and keeps risk=null / stale distinct", () => {
 const dash = managerDashboard({
  countsByStatus: { TO_DO: 1, IN_PROGRESS: 2, BLOCKED: 0, REVIEW: 1, DONE: 0 },
  countsByRiskLevel: { LOW: 1, MEDIUM: 1, HIGH: 0 },
  riskNotCurrentTaskCount: 2,
  partialCoverageTaskCount: 1,
  overloadedMembers: [{ subjectUserId: id, displayName: "An", horizonAt: at, workloadRatioPercent: 125.5, affectedTaskCount: 3 }],
  milestoneReadyCount: 1,
  pendingWithdrawalRequestCount: 0,
  pendingCapacityApprovalCount: 1,
  pendingOpenWorkRequestCount: 2,
  awaitingReviewCount: 1,
  tasks: [
   { id: taskId, title: "Poster", teamName: "Marketing", status: "IN_PROGRESS", risk: null },
   { id: snapshotId, title: "Ads", teamName: "Ads", status: "TO_DO", risk: { riskLevel: "HIGH", isCurrent: false, evaluatedAt: at, evaluationCoverage: "PARTIAL" } },
  ],
  page: 1,
  pageSize: 10,
  total: 2,
 }, 1, 10);
 assert.equal(dash.tasks[0].risk, null);
 assert.equal(formatRiskStatus(dash.tasks[0].risk).label, "Chưa đánh giá");
 assert.equal(formatRiskStatus(dash.tasks[1].risk).label, "Đánh giá đã cũ");
 assert.equal(dash.overloadedMembers[0].workloadRatioPercent, 125.5);
 assert.throws(() => managerDashboard({ countsByStatus: {}, countsByRiskLevel: { LOW: 0, MEDIUM: 0, HIGH: 0 }, tasks: [], page: 2, pageSize: 10, total: 0 }, 1, 10));
});

test("myWorkDashboard preserves null workload metrics as unknown, never 0", () => {
 const dash = myWorkDashboard({
  myTasks: { items: [{ id: taskId, title: "Content", teamName: "Marketing", status: "IN_PROGRESS", risk: { riskLevel: "MEDIUM", isCurrent: true, evaluatedAt: at, evaluationCoverage: "PARTIAL" } }], page: 1, pageSize: 10, total: 1 },
  tasksAwaitingMyConfirmation: [],
  myWorkload: {
   capacity: { status: "PENDING_APPROVAL", declaredWeeklyHours: 20, approvedWeeklyHours: null },
   r09Horizons: [
    { horizonAt: at, approvedWeeklyHours: null, availableHours: null, cumulativeRemainingHours: 12, workloadRatioPercent: null },
    { horizonAt: "2026-12-10T00:00:00.000Z", approvedWeeklyHours: 40, availableHours: 0, cumulativeRemainingHours: 0, workloadRatioPercent: 0 },
   ],
  },
  counts: { myTasks: 1, pendingDirectAssignments: 0, myOpenWorkRequests: 0, tasksAwaitingMyConfirmation: 0 },
 }, 1, 10);
 assert.equal(dash.myWorkload.capacity?.approvedWeeklyHours, null);
 assert.equal(formatWorkloadMetric(dash.myWorkload.capacity?.approvedWeeklyHours, "hours"), "Chưa có dữ liệu");
 assert.equal(formatWorkloadMetric(dash.myWorkload.r09Horizons[0].workloadRatioPercent, "percent"), "Chưa có dữ liệu");
 assert.equal(formatWorkloadMetric(dash.myWorkload.r09Horizons[1].workloadRatioPercent, "percent"), "0%");
 assert.equal(formatRiskStatus(dash.myTasks.items[0].risk).label, "Rủi ro trung bình · Đánh giá một phần");
});

test("resolveDashboardPanelState never presents an error as an empty list", () => {
 assert.equal(resolveDashboardPanelState(null, "Lỗi tải 403", () => true), "error");
 assert.equal(resolveDashboardPanelState({ items: [] }, "Lỗi mạng", (d) => d.items.length === 0), "error");
 assert.equal(resolveDashboardPanelState(null, null, () => true), "loading");
 assert.equal(resolveDashboardPanelState({ items: [] }, null, (d) => d.items.length === 0), "empty");
 assert.equal(resolveDashboardPanelState({ items: [1] }, null, (d) => d.items.length === 0), "ready");
});

test("Task DONE with risk=null displays non-applicable instead of unassessed; stale counts stay distinct", () => {
 assert.equal(formatRiskStatus(null, "DONE").label, "Không áp dụng (Đã xong)");
 assert.equal(formatRiskStatus(null, "IN_PROGRESS").label, "Chưa đánh giá");
 assert.equal(formatRiskStatus({ riskLevel: "HIGH", isCurrent: false, evaluatedAt: at, evaluationCoverage: "COMPLETE" }, "IN_PROGRESS").label, "Đánh giá đã cũ");
 const dash = managerDashboard({
  countsByStatus: { TO_DO: 0, IN_PROGRESS: 1, BLOCKED: 0, REVIEW: 0, DONE: 1 },
  countsByRiskLevel: { LOW: 0, MEDIUM: 0, HIGH: 1 },
  riskNotCurrentTaskCount: 1,
  partialCoverageTaskCount: 0,
  overloadedMembers: [],
  milestoneReadyCount: 0,
  pendingWithdrawalRequestCount: 0,
  pendingCapacityApprovalCount: 0,
  pendingOpenWorkRequestCount: 0,
  awaitingReviewCount: 0,
  tasks: [
   { id: taskId, title: "Done task", teamName: "Marketing", status: "DONE", risk: null },
   { id: snapshotId, title: "Stale task", teamName: "Marketing", status: "IN_PROGRESS", risk: { riskLevel: "HIGH", isCurrent: false, evaluatedAt: at, evaluationCoverage: "COMPLETE" } },
  ],
  page: 1,
  pageSize: 10,
  total: 2,
 }, 1, 10);
 assert.equal(dash.countsByRiskLevel.HIGH, 1);
 assert.equal(dash.riskNotCurrentTaskCount, 1);
 assert.equal(formatRiskStatus(dash.tasks[0].risk, dash.tasks[0].status).label, "Không áp dụng (Đã xong)");
 assert.equal(formatRiskStatus(dash.tasks[1].risk, dash.tasks[1].status).label, "Đánh giá đã cũ");
});

test("manager and review routes do not fall back to legacy demo client for seeded or other workspaces", () => {
 const appRoot = path.resolve(process.cwd(), "src/app/(protected)/(workspace)");
 const mgrSrc = fs.readFileSync(path.join(appRoot, "manager/page.tsx"), "utf8");
 assert.equal(mgrSrc.includes("@/lib/api/client"), false, "manager/page.tsx must not import legacy demo client");
 assert.equal(mgrSrc.includes("isDemoWorkspace"), false, "manager/page.tsx must not branch on seeded demo workspace ID");
 assert.equal(mgrSrc.includes("ManagerDashboardView"), true);
});

test("alert preserves groupKey and groupAlertsByRootCause groups shared root causes while keeping individual alerts", () => {
 const a1 = alert({ id: taskId, taskId, milestoneId: null, taskTitle: "Poster", milestoneName: null, type: "RISK", riskLevel: "HIGH", status: "OPEN", openedAt: at, unread: true, groupKey: "risk:root-1" });
 const a2 = alert({ id: snapshotId, taskId: null, milestoneId: id, taskTitle: null, milestoneName: "Launch", type: "MILESTONE_CONFIRMATION", riskLevel: null, status: "OPEN", openedAt: at, unread: false, groupKey: "risk:root-1" });
 const a3 = alert({ id, taskId: null, milestoneId: null, taskTitle: null, milestoneName: null, type: "EARLY_DEPENDENCY", riskLevel: "MEDIUM", status: "OPEN", openedAt: at, unread: true, groupKey: null });
 assert.equal(a1.groupKey, "risk:root-1");
 assert.equal(a3.groupKey, null);
 const groups = groupAlertsByRootCause([a1, a2, a3]);
 assert.equal(groups.length, 2);
 assert.equal(groups[0].groupKey, "risk:root-1");
 assert.equal(groups[0].items.length, 2);
 assert.equal(groups[1].items.length, 1);
});

test("canDeletePrivateThread stays independent of contextReady when thread owner still has access", () => {
 assert.equal(canDeletePrivateThread({ hasThreadId: true, denied: false, busy: false, processing: false }), true);
 assert.equal(canDeletePrivateThread({ hasThreadId: true, denied: true, busy: false, processing: false }), false);
 assert.equal(canDeletePrivateThread({ hasThreadId: true, denied: false, busy: true, processing: false }), false);
 assert.equal(canDeletePrivateThread({ hasThreadId: true, denied: false, busy: false, processing: true }), false);
 assert.equal(canDeletePrivateThread({ hasThreadId: false, denied: false, busy: false, processing: false }), false);
});

test("formatEvidenceValue rounds numbers to at most 2 decimal places and handles null/boolean", () => {
 assert.equal(formatEvidenceValue(null, "hours"), "Chưa có dữ liệu");
 assert.equal(formatEvidenceValue(true, null), "Có");
 assert.equal(formatEvidenceValue(false, null), "Không");
 assert.equal(formatEvidenceValue(12.3456, "hours"), "12,35 giờ");
 assert.equal(formatEvidenceValue(60, "percent"), "60%");
});

test("formatChatMessageText distinguishes FAILED turns from revoked-context redaction", () => {
 assert.equal(
  formatChatMessageText({ status: "FAILED", content: "" }),
  "Trợ lý chưa trả lời được lượt này. Bạn có thể thử lại hoặc đặt câu hỏi khác.",
 );
 assert.equal(
  formatChatMessageText({ status: "SUCCESS", content: "" }),
  "Nội dung không còn được phép hiển thị trong ngữ cảnh hiện tại.",
 );
 assert.equal(formatChatMessageText({ status: "SUCCESS", content: "Phân tích hợp lệ" }), "Phân tích hợp lệ");
});

test("activeCitationSnapshot disables evidence anchor links when snapshot is stale or failed", () => {
 const snap = snapshot(rawSnapshot(), taskId);
 assert.equal(activeCitationSnapshot({ isCurrent: true, snapshot: snap, evaluationError: null }), snap);
 assert.equal(activeCitationSnapshot({ isCurrent: false, snapshot: snap, evaluationError: null }), null);
 assert.equal(activeCitationSnapshot({ isCurrent: true, snapshot: snap, evaluationError: "RISK_EVALUATION_FAILED" }), null);
 assert.equal(activeCitationSnapshot(null), null);
});
