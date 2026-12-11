import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSIGNMENT_ENDED_REASONS,
  ASSIGNMENT_RESPONSE_VALUES,
  ASSIGNMENT_SOURCES,
  ASSIGNMENT_STATUSES,
  OPEN_WORK_BLOCKED_REASONS,
  OPEN_WORK_CLOSED_REASONS,
  OPEN_WORK_DECISION_REASON_CODES,
  OPEN_WORK_STATES,
  REQUEST_STATUSES,
} from "./contract";
import {
  assignmentListQueryToSearchParams,
  isUuid,
  myAssignmentListQueryToSearchParams,
  parseAssignmentListQuery,
  parseOpenWorkRequestListQuery,
  validateAssignmentRespondInput,
  validateDirectAssignmentCreateInput,
  validateManagerEndAssignmentInput,
  validateOpenWorkApplyInput,
  validateOpenWorkApproveInput,
  validateOpenWorkRejectInput,
  validateOpenWorkVersionInput,
  validateTaskRolePatchInput,
} from "./validation";
import { TaskApiError, toAssignmentErrorInfo } from "./errors";
import {
  approveOpenWorkRequest,
  checkOpenWorkEligibility,
  closeOpenWorkRegistration,
  createDirectAssignments,
  createOpenWorkRequest,
  listMyAssignments,
  listMyOpenWorkRequests,
  listTaskAssignments,
  listTaskOpenWorkRequests,
  listWorkspaceOpenWorkRequests,
  managerEndAssignment,
  openWorkRegistration,
  rejectOpenWorkRequest,
  respondToAssignment,
  updateAssignmentTaskRole,
  withdrawOpenWorkRequest,
} from "./client";

const TASK_ID = "550e8400-e29b-41d4-a716-446655440000";
const ASSIGNMENT_ID = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID_2 = "22222222-2222-4222-8222-222222222222";
const REQUEST_ID = "33333333-3333-4333-8333-333333333333";
const WORKSPACE_ID = "44444444-4444-4444-8444-44444444abcd";
const ROLE_ID = "55555555-5555-4555-8555-55555555abcd";

test("contract: hằng số trạng thái phân công và Open Work khớp backend", () => {
  assert.deepEqual([...ASSIGNMENT_STATUSES], [
    "PENDING_ACCEPTANCE",
    "ACCEPTED",
    "DECLINED",
  ]);
  assert.deepEqual([...ASSIGNMENT_SOURCES], ["DIRECT", "OPEN_WORK", "REPLACEMENT"]);
  assert.deepEqual([...ASSIGNMENT_ENDED_REASONS], [
    "DECLINED",
    "CANCELLED_BY_MANAGER",
    "WITHDRAWN",
    "REPLACED",
    "ENDED_BY_MANAGER",
  ]);
  assert.deepEqual([...OPEN_WORK_STATES], [
    "NOT_OPENED",
    "OPEN",
    "TEMPORARILY_FULL",
    "CLOSED",
  ]);
  assert.deepEqual([...OPEN_WORK_CLOSED_REASONS], ["FILLED", "MANAGER_CLOSED"]);
  assert.deepEqual([...OPEN_WORK_DECISION_REASON_CODES], [
    "FILLED",
    "MANAGER_CLOSED",
    "MANAGER_REJECTED",
  ]);
  assert.deepEqual([...OPEN_WORK_BLOCKED_REASONS], [
    "ALREADY_RESPONSIBLE",
    "DUPLICATE_PENDING",
    "TEMPORARILY_FULL",
    "CLOSED",
    "NOT_OPENED",
    "TASK_STATUS_NOT_ALLOWED",
  ]);
  assert.deepEqual([...REQUEST_STATUSES], [
    "PENDING",
    "APPROVED",
    "REJECTED",
    "WITHDRAWN",
  ]);
  assert.deepEqual([...ASSIGNMENT_RESPONSE_VALUES], ["ACCEPTED", "DECLINED"]);
});

test("validation: isUuid chỉ chấp nhận UUID chữ thường", () => {
  assert.equal(isUuid(TASK_ID), true);
  assert.equal(isUuid(TASK_ID.toUpperCase()), false);
  assert.equal(isUuid("not-a-uuid"), false);
  assert.equal(isUuid(""), false);
});

test("validation: createDirect kiểm expectedVersion, userIds và taskRoleId", () => {
  const valid = validateDirectAssignmentCreateInput({
    expectedVersion: 3,
    userIds: [USER_ID, USER_ID_2],
    taskRoleId: null,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.expectedVersion, 3);
    assert.deepEqual(valid.value.userIds, [USER_ID, USER_ID_2]);
    assert.equal(valid.value.taskRoleId, null);
  }

  const missingTaskRole = validateDirectAssignmentCreateInput({
    expectedVersion: 1,
    userIds: [USER_ID],
  });
  assert.equal(missingTaskRole.ok, true);
  if (missingTaskRole.ok) assert.equal("taskRoleId" in missingTaskRole.value, false);

  for (const expectedVersion of [0, -1, 1.5, "2", undefined]) {
    const res = validateDirectAssignmentCreateInput({
      expectedVersion,
      userIds: [USER_ID],
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert(res.fields.expectedVersion);
  }

  const bad = validateDirectAssignmentCreateInput({
    expectedVersion: 1,
    userIds: [USER_ID, USER_ID],
    taskRoleId: TASK_ID.toUpperCase(),
    extra: true,
  });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert(bad.fields.userIds);
    assert(bad.fields.taskRoleId);
    assert(bad.fields.request);
  }

  const empty = validateDirectAssignmentCreateInput({
    expectedVersion: 1,
    userIds: [],
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert(empty.fields.userIds);
});

test("validation: respond oneOf - ACCEPTED cấm reason, DECLINED reason tùy chọn", () => {
  const accepted = validateAssignmentRespondInput({
    expectedVersion: 1,
    response: "ACCEPTED",
  });
  assert.equal(accepted.ok, true);
  if (accepted.ok) assert.equal("reason" in accepted.value, false);

  const acceptedWithReason = validateAssignmentRespondInput({
    expectedVersion: 1,
    response: "ACCEPTED",
    reason: "không nên có",
  });
  assert.equal(acceptedWithReason.ok, false);
  if (!acceptedWithReason.ok) assert(acceptedWithReason.fields.reason);

  const declined = validateAssignmentRespondInput({
    expectedVersion: 2,
    response: "DECLINED",
    reason: "  bận việc  ",
  });
  assert.equal(declined.ok, true);
  if (declined.ok) assert.equal(declined.value.reason, "bận việc");

  const declinedEmpty = validateAssignmentRespondInput({
    expectedVersion: 2,
    response: "DECLINED",
    reason: "   ",
  });
  assert.equal(declinedEmpty.ok, true);
  if (declinedEmpty.ok) assert.equal("reason" in declinedEmpty.value, false);

  const declinedTooLong = validateAssignmentRespondInput({
    expectedVersion: 2,
    response: "DECLINED",
    reason: "x".repeat(1001),
  });
  assert.equal(declinedTooLong.ok, false);
  if (!declinedTooLong.ok) assert(declinedTooLong.fields.reason);

  for (const response of ["PENDING", "accepted", 1, undefined]) {
    const res = validateAssignmentRespondInput({ expectedVersion: 1, response });
    assert.equal(res.ok, false);
    if (!res.ok) assert(res.fields.response);
  }

  const unknown = validateAssignmentRespondInput({
    expectedVersion: 1,
    response: "DECLINED",
    extra: 1,
  });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert(unknown.fields.request);
});

test("validation: manager-end và task-role yêu cầu reason 1..10000 sau trim", () => {
  const okManager = validateManagerEndAssignmentInput({
    expectedVersion: 1,
    reason: "  kết thúc  ",
  });
  assert.equal(okManager.ok, true);
  if (okManager.ok) assert.equal(okManager.value.reason, "kết thúc");

  for (const reason of ["", "   ", "x".repeat(10001), undefined]) {
    const res = validateManagerEndAssignmentInput({ expectedVersion: 1, reason });
    assert.equal(res.ok, false);
    if (!res.ok) assert(res.fields.reason);
  }

  const okRole = validateTaskRolePatchInput({
    expectedVersion: 1,
    taskRoleId: null,
    reason: "đổi nhãn",
  });
  assert.equal(okRole.ok, true);
  if (okRole.ok) {
    assert.equal(okRole.value.taskRoleId, null);
    assert.equal(okRole.value.reason, "đổi nhãn");
  }

  const missingRole = validateTaskRolePatchInput({
    expectedVersion: 1,
    reason: "đổi nhãn",
  });
  assert.equal(missingRole.ok, false);
  if (!missingRole.ok) assert(missingRole.fields.taskRoleId);

  const badRole = validateTaskRolePatchInput({
    expectedVersion: 1,
    taskRoleId: ROLE_ID.toUpperCase(),
    reason: "đổi nhãn",
  });
  assert.equal(badRole.ok, false);
  if (!badRole.ok) assert(badRole.fields.taskRoleId);

  const missingReason = validateTaskRolePatchInput({
    expectedVersion: 1,
    taskRoleId: ROLE_ID,
    reason: "   ",
  });
  assert.equal(missingReason.ok, false);
  if (!missingReason.ok) assert(missingReason.fields.reason);
});

test("validation: Open Work version/apply/approve/reject", () => {
  const version = validateOpenWorkVersionInput({ expectedVersion: 4 });
  assert.equal(version.ok, true);
  if (version.ok) assert.equal(version.value.expectedVersion, 4);

  const versionUnknown = validateOpenWorkVersionInput({
    expectedVersion: 1,
    reason: "x",
  });
  assert.equal(versionUnknown.ok, false);
  if (!versionUnknown.ok) assert(versionUnknown.fields.request);

  const apply = validateOpenWorkApplyInput({
    expectedVersion: 1,
    reason: "  em phù hợp  ",
  });
  assert.equal(apply.ok, true);
  if (apply.ok) assert.equal(apply.value.reason, "em phù hợp");

  const applyEmpty = validateOpenWorkApplyInput({
    expectedVersion: 1,
    reason: "",
  });
  assert.equal(applyEmpty.ok, true);
  if (applyEmpty.ok) assert.equal(applyEmpty.value.reason, "");

  const applyTooLong = validateOpenWorkApplyInput({
    expectedVersion: 1,
    reason: "x".repeat(1001),
  });
  assert.equal(applyTooLong.ok, false);
  if (!applyTooLong.ok) assert(applyTooLong.fields.reason);

  const approve = validateOpenWorkApproveInput({
    expectedVersion: 2,
    taskRoleId: null,
  });
  assert.equal(approve.ok, true);
  if (approve.ok) assert.equal(approve.value.taskRoleId, null);

  const approveUnknown = validateOpenWorkApproveInput({
    expectedVersion: 2,
    reason: "x",
  });
  assert.equal(approveUnknown.ok, false);
  if (!approveUnknown.ok) assert(approveUnknown.fields.request);

  const reject = validateOpenWorkRejectInput({ reason: "  hết suất  " });
  assert.equal(reject.ok, true);
  if (reject.ok) assert.equal(reject.value.reason, "hết suất");

  const rejectWithVersion = validateOpenWorkRejectInput({
    reason: "hết suất",
    expectedVersion: 1,
  });
  assert.equal(rejectWithVersion.ok, false);
  if (!rejectWithVersion.ok) assert(rejectWithVersion.fields.request);

  const rejectEmpty = validateOpenWorkRejectInput({ reason: "   " });
  assert.equal(rejectEmpty.ok, false);
  if (!rejectEmpty.ok) assert(rejectEmpty.fields.reason);
});

test("validation: parseAssignmentListQuery phân trang, status, active, workspaceId", () => {
  const ok = parseAssignmentListQuery(
    new URLSearchParams({
      page: "2",
      pageSize: "50",
      status: "ACCEPTED",
      active: "true",
      workspaceId: WORKSPACE_ID,
    }),
    { allowWorkspaceId: true },
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.page, 2);
    assert.equal(ok.value.pageSize, 50);
    assert.equal(ok.value.status, "ACCEPTED");
    assert.equal(ok.value.active, true);
    assert.equal(ok.value.workspaceId, WORKSPACE_ID);
  }

  const defaults = parseAssignmentListQuery(new URLSearchParams());
  assert.equal(defaults.ok, true);
  if (defaults.ok) {
    assert.equal(defaults.value.page, 1);
    assert.equal(defaults.value.pageSize, 20);
  }

  const invalidQueries: Record<string, string>[] = [
    { pageSize: "101" },
    { status: "DONE" },
    { active: "yes" },
    { foo: "bar" },
    { workspaceId: WORKSPACE_ID },
  ];
  for (const params of invalidQueries) {
    const res = parseAssignmentListQuery(new URLSearchParams(params));
    assert.equal(res.ok, false);
  }

  const upperWs = parseAssignmentListQuery(
    new URLSearchParams({ workspaceId: WORKSPACE_ID.toUpperCase() }),
    { allowWorkspaceId: true },
  );
  assert.equal(upperWs.ok, false);
  if (!upperWs.ok) assert(upperWs.fields.workspaceId);
});

test("validation: parseOpenWorkRequestListQuery theo từng biến thể", () => {
  const task = parseOpenWorkRequestListQuery(
    new URLSearchParams({ page: "1", pageSize: "10" }),
    "task",
  );
  assert.equal(task.ok, true);

  const taskRejectsStatus = parseOpenWorkRequestListQuery(
    new URLSearchParams({ status: "PENDING" }),
    "task",
  );
  assert.equal(taskRejectsStatus.ok, false);
  if (!taskRejectsStatus.ok) assert(taskRejectsStatus.fields.request);

  const mine = parseOpenWorkRequestListQuery(
    new URLSearchParams({
      status: "PENDING",
      taskId: TASK_ID,
      workspaceId: WORKSPACE_ID,
    }),
    "mine",
  );
  assert.equal(mine.ok, true);
  if (mine.ok) {
    assert.equal(mine.value.status, "PENDING");
    assert.equal(mine.value.taskId, TASK_ID);
    assert.equal(mine.value.workspaceId, WORKSPACE_ID);
  }

  const workspace = parseOpenWorkRequestListQuery(
    new URLSearchParams({ teamId: TASK_ID, status: "APPROVED" }),
    "workspace",
  );
  assert.equal(workspace.ok, true);
  if (workspace.ok) {
    assert.equal(workspace.value.teamId, TASK_ID);
    assert.equal(workspace.value.status, "APPROVED");
  }

  const workspaceRejectsWorkspaceId = parseOpenWorkRequestListQuery(
    new URLSearchParams({ workspaceId: WORKSPACE_ID }),
    "workspace",
  );
  assert.equal(workspaceRejectsWorkspaceId.ok, false);
});

test("validation: các hàm serialize query tạo đúng tham số", () => {
  const assignment = assignmentListQueryToSearchParams({
    page: 2,
    pageSize: 10,
    status: "ACCEPTED",
    active: false,
  });
  assert.equal(assignment.get("page"), "2");
  assert.equal(assignment.get("pageSize"), "10");
  assert.equal(assignment.get("status"), "ACCEPTED");
  assert.equal(assignment.get("active"), "false");

  const mine = myAssignmentListQueryToSearchParams({
    workspaceId: WORKSPACE_ID,
  });
  assert.equal(mine.get("workspaceId"), WORKSPACE_ID);
});

test("errors: ánh xạ lỗi assignment/Open Work sang tiếng Việt tự nhiên", () => {
  const cases: Array<[number, string, RegExp]> = [
    [409, "VERSION_CONFLICT", /tải lại/i],
    [409, "CAPACITY_EXCEEDED", /đủ số người nhận/i],
    [409, "UNIQUE_CONFLICT", /đề nghị giao việc/i],
    [409, "OPEN_WORK_TEMPORARILY_FULL", /hết suất/i],
    [422, "OPEN_WORK_CLOSED", /chưa mở hoặc đã đóng/i],
    [422, "INVALID_STATE_TRANSITION", /trạng thái/i],
    [422, "ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW", /bước duyệt/i],
    [422, "RESPONSIBILITY_REQUIRED", /người nhận cuối cùng/i],
    [403, "FORBIDDEN", /quyền/i],
    [404, "NOT_FOUND", /Không tìm thấy/i],
  ];

  for (const [status, code, pattern] of cases) {
    const info = toAssignmentErrorInfo(new TaskApiError(status, code, "raw", {}));
    assert.equal(info.status, status);
    assert.equal(info.code, code);
    assert.match(info.message, pattern);
    assert.doesNotMatch(
      info.message,
      /expectedVersion|VERSION_CONFLICT|INVALID_STATE_TRANSITION|OPEN_WORK_CLOSED|RESPONSIBILITY_REQUIRED/,
    );
  }
});

test("errors: VALIDATION_ERROR giữ fields và nêu invalidUserIds", () => {
  const plain = toAssignmentErrorInfo(
    new TaskApiError(400, "VALIDATION_ERROR", "raw", {
      fields: { name: ["bắt buộc"] },
    }),
  );
  assert.equal(plain.message, "Dữ liệu gửi lên không hợp lệ.");
  assert.deepEqual(plain.fields, { name: ["bắt buộc"] });

  const invalidMembers = toAssignmentErrorInfo(
    new TaskApiError(400, "VALIDATION_ERROR", "raw", {
      fields: { userIds: ["không hoạt động"] },
      invalidUserIds: [USER_ID, USER_ID_2],
    }),
  );
  assert.match(invalidMembers.message, /thành viên đang hoạt động/i);
  assert.deepEqual(invalidMembers.invalidUserIds, [USER_ID, USER_ID_2]);
  assert.deepEqual(invalidMembers.fields, { userIds: ["không hoạt động"] });

  const internal = toAssignmentErrorInfo(new Error("boom"));
  assert.equal(internal.status, 500);
  assert.equal(internal.code, "INTERNAL_ERROR");
});

test("client: tất cả thao tác gọi đúng đường dẫn, method và payload", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; method?: string; body?: string }[] = [];

  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push({
      url,
      method: init?.method,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    const params = new URL(url, "http://qa.local").searchParams;
    const result = !init?.method || init.method === "GET"
      ? { page: Number(params.get("page") ?? 1), pageSize: Number(params.get("pageSize") ?? 20), total: 0, items: [] }
      : {};
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await listMyAssignments({
      page: 2,
      status: "ACCEPTED",
      workspaceId: WORKSPACE_ID,
    });
    assert.equal(
      calls[0].url,
      `/api/assignments?page=2&status=ACCEPTED&workspaceId=${WORKSPACE_ID}`,
    );

    await listTaskAssignments(TASK_ID, { active: true, pageSize: 50 });
    assert.equal(
      calls[1].url,
      `/api/tasks/${TASK_ID}/assignments?pageSize=50&active=true`,
    );

    await createDirectAssignments(TASK_ID, {
      expectedVersion: 1,
      userIds: [USER_ID],
      taskRoleId: null,
    });
    assert.equal(calls[2].url, `/api/tasks/${TASK_ID}/direct-assignments`);
    assert.equal(calls[2].method, "POST");
    assert(calls[2].body?.includes('"userIds":["' + USER_ID + '"]'));

    await respondToAssignment(ASSIGNMENT_ID, {
      expectedVersion: 2,
      response: "DECLINED",
      reason: "bận",
    });
    assert.equal(calls[3].url, `/api/assignments/${ASSIGNMENT_ID}/respond`);
    assert.equal(calls[3].method, "POST");
    assert(calls[3].body?.includes('"response":"DECLINED"'));

    await managerEndAssignment(ASSIGNMENT_ID, {
      expectedVersion: 3,
      reason: "kết thúc",
    });
    assert.equal(calls[4].url, `/api/assignments/${ASSIGNMENT_ID}/manager-end`);
    assert.equal(calls[4].method, "POST");

    await updateAssignmentTaskRole(ASSIGNMENT_ID, {
      expectedVersion: 4,
      taskRoleId: ROLE_ID,
      reason: "đổi nhãn",
    });
    assert.equal(calls[5].url, `/api/assignments/${ASSIGNMENT_ID}/task-role`);
    assert.equal(calls[5].method, "PATCH");

    await openWorkRegistration(TASK_ID, { expectedVersion: 5 });
    assert.equal(calls[6].url, `/api/tasks/${TASK_ID}/open-work/open`);
    assert.equal(calls[6].method, "POST");

    await closeOpenWorkRegistration(TASK_ID, { expectedVersion: 6 });
    assert.equal(calls[7].url, `/api/tasks/${TASK_ID}/open-work/close`);
    assert.equal(calls[7].method, "POST");

    await checkOpenWorkEligibility(TASK_ID);
    assert.equal(
      calls[8].url,
      `/api/tasks/${TASK_ID}/open-work/eligibility`,
    );
    assert.equal(calls[8].method, undefined);

    await listTaskOpenWorkRequests(TASK_ID, { page: 1, pageSize: 10 });
    assert.equal(
      calls[9].url,
      `/api/tasks/${TASK_ID}/open-work/requests?page=1&pageSize=10`,
    );

    await createOpenWorkRequest(TASK_ID, {
      expectedVersion: 7,
      reason: "phù hợp",
    });
    assert.equal(calls[10].url, `/api/tasks/${TASK_ID}/open-work/requests`);
    assert.equal(calls[10].method, "POST");
    assert(calls[10].body?.includes('"reason":"phù hợp"'));

    await listMyOpenWorkRequests({
      status: "PENDING",
      workspaceId: WORKSPACE_ID,
    });
    assert.equal(
      calls[11].url,
      `/api/open-work-requests?status=PENDING&workspaceId=${WORKSPACE_ID}`,
    );

    await listWorkspaceOpenWorkRequests(WORKSPACE_ID, {
      teamId: TASK_ID,
      status: "PENDING",
    });
    assert.equal(
      calls[12].url,
      `/api/workspaces/${WORKSPACE_ID}/open-work-requests?status=PENDING&teamId=${TASK_ID}`,
    );

    await withdrawOpenWorkRequest(REQUEST_ID);
    assert.equal(
      calls[13].url,
      `/api/open-work-requests/${REQUEST_ID}/withdraw`,
    );
    assert.equal(calls[13].method, "POST");
    assert.equal(calls[13].body, undefined);

    await approveOpenWorkRequest(REQUEST_ID, {
      expectedVersion: 8,
      taskRoleId: null,
    });
    assert.equal(calls[14].url, `/api/open-work-requests/${REQUEST_ID}/approve`);
    assert.equal(calls[14].method, "POST");

    await rejectOpenWorkRequest(REQUEST_ID, { reason: "hết suất" });
    assert.equal(calls[15].url, `/api/open-work-requests/${REQUEST_ID}/reject`);
    assert.equal(calls[15].method, "POST");
    assert(calls[15].body?.includes('"reason":"hết suất"'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
