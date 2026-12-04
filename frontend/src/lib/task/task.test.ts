import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSIGNMENT_MODES,
  DEADLINE_TYPES,
  MAX_EFFORT_HOURS,
  MAX_REQUIRED_PEOPLE,
  OPEN_WORK_STATES,
  PRIORITIES,
  RISK_LEVELS,
  TASK_STATUSES,
} from "./contract";
import { TaskApiError, readTaskResponse } from "./errors";
import {
  isRfc3339DateTime,
  isUuid,
  parseTaskListQuery,
  taskListQueryToSearchParams,
  validateRequiredPeopleInput,
  validateTaskCreateInput,
  validateTaskUpdateInput,
} from "./validation";
import {
  readJsonObject,
  taskFailureResponse,
  taskJson,
  validationFailure,
} from "./route-helpers";
import {
  createTask,
  getTask,
  listTasks,
  updateTask,
  updateTaskRequiredPeople,
} from "./client";
import { taskBackendRequest } from "./backend";
import {
  canCreateTask,
  canEditTask,
  canUpdateRequiredPeople,
  formatUnsupportedFilterNames,
} from "./permissions";
import { toTaskErrorInfo } from "../../components/task/errors";

const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";
const VALID_UUID_2 = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const VALID_DATE = "2026-12-01T10:00:00Z";

test("contract: hằng số miền giá trị theo đúng OpenAPI 0.3.3-draft", () => {
  assert.deepEqual([...TASK_STATUSES], [
    "TO_DO",
    "IN_PROGRESS",
    "BLOCKED",
    "REVIEW",
    "DONE",
  ]);
  assert.deepEqual([...PRIORITIES], ["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
  assert.deepEqual([...ASSIGNMENT_MODES], ["DIRECT", "OPEN_WORK"]);
  assert.deepEqual([...DEADLINE_TYPES], ["FIXED", "FLEXIBLE"]);
  assert.deepEqual([...RISK_LEVELS], ["LOW", "MEDIUM", "HIGH"]);
  assert.deepEqual([...OPEN_WORK_STATES], [
    "NOT_OPENED",
    "OPEN",
    "TEMPORARILY_FULL",
    "CLOSED",
  ]);
  assert.equal(MAX_EFFORT_HOURS, 999999.99);
  assert.equal(MAX_REQUIRED_PEOPLE, 2147483647);
});

test("errors: TaskApiError đóng gói đầy đủ code, message và details", () => {
  const err = new TaskApiError(422, "FILTER_NOT_AVAILABLE", "Chưa hỗ trợ.", {
    unsupportedFilters: ["riskLevel"],
    fields: { title: ["bắt buộc"] },
  });
  assert.equal(err.status, 422);
  assert.equal(err.code, "FILTER_NOT_AVAILABLE");
  assert.equal(err.message, "Chưa hỗ trợ.");
  assert.deepEqual(err.details.unsupportedFilters, ["riskLevel"]);
  assert.deepEqual(err.fields, { title: ["bắt buộc"] });

  const simpleErr = new TaskApiError(500, "API_ERROR", "Lỗi");
  assert.deepEqual(simpleErr.fields, {});
});

test("errors: readTaskResponse phân tích lỗi và thành công", async () => {
  const okRes = new Response(JSON.stringify({ id: VALID_UUID }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
  const data = await readTaskResponse<{ id: string }>(okRes);
  assert.equal(data.id, VALID_UUID);

  const failRes = new Response(
    JSON.stringify({
      error: {
        code: "VERSION_CONFLICT",
        message: "Xung đột phiên bản",
        details: { currentVersion: 2 },
      },
    }),
    { status: 409, headers: { "Content-Type": "application/json" } },
  );

  await assert.rejects(
    async () => readTaskResponse(failRes),
    (err: unknown) => {
      assert(err instanceof TaskApiError);
      assert.equal(err.status, 409);
      assert.equal(err.code, "VERSION_CONFLICT");
      assert.equal(err.details.currentVersion, 2);
      return true;
    },
  );
});

test("validation: isUuid kiểm tra chính xác định dạng UUID", () => {
  assert.equal(isUuid(VALID_UUID), true);
  assert.equal(isUuid("not-a-uuid"), false);
  assert.equal(isUuid(""), false);
  assert.equal(isUuid(123), false);
  assert.equal(isUuid(null), false);
});

test("validation: isRfc3339DateTime kiểm tra ISO-8601 có cả giờ và múi giờ", () => {
  assert.equal(isRfc3339DateTime("2026-12-01T10:00:00Z"), true);
  assert.equal(isRfc3339DateTime("2026-12-01T10:00:00+07:00"), true);
  assert.equal(isRfc3339DateTime("2026-12-01T10:00:00.123Z"), true);
  assert.equal(isRfc3339DateTime("2026-12-01T10:00Z"), true);

  // Không hợp lệ: thiếu giờ, thiếu múi giờ, tháng/ngày sai
  assert.equal(isRfc3339DateTime("2026-12-01"), false);
  assert.equal(isRfc3339DateTime("2026-12-01T10:00:00"), false);
  assert.equal(isRfc3339DateTime("2026-02-30T10:00:00Z"), false);
  assert.equal(isRfc3339DateTime("invalid-date"), false);
});

test("validation: parseTaskListQuery hợp lệ và fallback workspaceCookie", () => {
  const params = new URLSearchParams({
    page: "2",
    pageSize: "50",
    status: "TO_DO",
    priority: "HIGH",
    riskLevel: "HIGH",
    assignmentMode: "DIRECT",
    openWorkState: "OPEN",
    teamId: VALID_UUID,
    accountableUserId: VALID_UUID,
    responsibleUserId: VALID_UUID_2,
    deadlineBefore: "2026-12-31T23:59:59Z",
    deadlineAfter: "2026-12-01T00:00:00Z",
  });

  const res = parseTaskListQuery(params, VALID_UUID);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.workspaceId, VALID_UUID);
    assert.equal(res.value.page, 2);
    assert.equal(res.value.pageSize, 50);
    assert.equal(res.value.status, "TO_DO");
    assert.equal(res.value.priority, "HIGH");
    assert.equal(res.value.riskLevel, "HIGH");
    assert.equal(res.value.assignmentMode, "DIRECT");
    assert.equal(res.value.openWorkState, "OPEN");
    assert.equal(res.value.teamId, VALID_UUID);
    assert.equal(res.value.responsibleUserId, VALID_UUID_2);
  }
});

test("validation: parseTaskListQuery từ chối tham số lạ, trùng hoặc giá trị sai", () => {
  // Thiếu workspaceId
  const noWs = parseTaskListQuery(new URLSearchParams());
  assert.equal(noWs.ok, false);
  if (!noWs.ok) assert(noWs.fields.workspaceId);

  // Tham số lạ
  const unknownParam = new URLSearchParams({ workspaceId: VALID_UUID, foo: "bar" });
  const unknownRes = parseTaskListQuery(unknownParam);
  assert.equal(unknownRes.ok, false);
  if (!unknownRes.ok) assert(unknownRes.fields.request);

  // Trùng tham số
  const dupParam = new URLSearchParams();
  dupParam.append("workspaceId", VALID_UUID);
  dupParam.append("page", "1");
  dupParam.append("page", "2");
  const dupRes = parseTaskListQuery(dupParam);
  assert.equal(dupRes.ok, false);
  if (!dupRes.ok) assert(dupRes.fields.page);

  // pageSize vượt 100
  const invalidSize = new URLSearchParams({
    workspaceId: VALID_UUID,
    pageSize: "101",
  });
  const sizeRes = parseTaskListQuery(invalidSize);
  assert.equal(sizeRes.ok, false);
  if (!sizeRes.ok) assert(sizeRes.fields.pageSize);
});

test("validation: taskListQueryToSearchParams chuyển đổi hai chiều nhất quán", () => {
  const query = {
    workspaceId: VALID_UUID,
    page: 1,
    pageSize: 20,
    status: "IN_PROGRESS" as const,
    riskLevel: "LOW" as const,
  };
  const sp = taskListQueryToSearchParams(query);
  assert.equal(sp.get("workspaceId"), VALID_UUID);
  assert.equal(sp.get("page"), "1");
  assert.equal(sp.get("pageSize"), "20");
  assert.equal(sp.get("status"), "IN_PROGRESS");
  assert.equal(sp.get("riskLevel"), "LOW");
});

test("validation: validateTaskCreateInput kiểm tra đầy đủ các trường và ràng buộc", () => {
  const validInput = {
    teamId: VALID_UUID,
    title: "  Task thử nghiệm  ",
    description: "Mô tả công việc",
    accountableUserId: VALID_UUID,
    milestoneId: VALID_UUID_2,
    priority: "HIGH",
    deadlineAt: VALID_DATE,
    deadlineType: "FIXED",
    effortEstimateHours: 12.5,
    requiredPeople: 2,
    assignmentMode: "DIRECT",
    requiredRoleIds: [VALID_UUID],
    requiredSkillIds: [VALID_UUID_2],
  };

  const res = validateTaskCreateInput(validInput);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.title, "Task thử nghiệm"); // Đã trim
    assert.equal(res.value.effortEstimateHours, 12.5);
    assert.equal(res.value.requiredPeople, 2);
  }

  // Lỗi: trường không hợp lệ, thiếu trường bắt buộc, effort 3 chữ số thập phân, requiredPeople 0
  const invalid = validateTaskCreateInput({
    teamId: "not-a-uuid",
    title: "",
    accountableUserId: VALID_UUID,
    priority: "INVALID_PRIORITY",
    deadlineAt: "not-a-date",
    deadlineType: "INVALID",
    effortEstimateHours: 12.345,
    requiredPeople: 0,
    assignmentMode: "INVALID",
    unknownField: true,
  });

  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert(invalid.fields.teamId);
    assert(invalid.fields.title);
    assert(invalid.fields.priority);
    assert(invalid.fields.deadlineAt);
    assert(invalid.fields.deadlineType);
    assert(invalid.fields.effortEstimateHours);
    assert(invalid.fields.requiredPeople);
    assert(invalid.fields.assignmentMode);
    assert(invalid.fields.request); // unknownField
  }
});

test("validation: validateTaskUpdateInput chặn status/accountableUserId/openWork và kiểm expectedVersion", () => {
  const validUpdate = {
    expectedVersion: 1,
    title: "Tiêu đề mới",
    description: null,
    milestoneId: null,
    priority: "LOW",
    effortEstimateHours: null,
    reason: "Dời hạn vì thời tiết",
  };

  const res = validateTaskUpdateInput(validUpdate);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.expectedVersion, 1);
    assert.equal(res.value.description, null);
    assert.equal(res.value.milestoneId, null);
    assert.equal(res.value.effortEstimateHours, null);
  }

  // Chặn status, accountableUserId, openWork
  const forbidden = validateTaskUpdateInput({
    expectedVersion: 1,
    status: "DONE",
    accountableUserId: VALID_UUID,
    openWork: {},
  });
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) {
    assert(forbidden.fields.status);
    assert(forbidden.fields.accountableUserId);
    assert(forbidden.fields.openWork);
  }
});

test("validation: validateRequiredPeopleInput kiểm tra số người và expectedVersion", () => {
  const res = validateRequiredPeopleInput({
    requiredPeople: 3,
    expectedVersion: 2,
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.requiredPeople, 3);
    assert.equal(res.value.expectedVersion, 2);
  }

  const invalid = validateRequiredPeopleInput({
    requiredPeople: 0,
    expectedVersion: 0,
    extra: 1,
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert(invalid.fields.requiredPeople);
    assert(invalid.fields.expectedVersion);
    assert(invalid.fields.request);
  }
});

test("route-helpers: taskJson, validationFailure và taskFailureResponse", () => {
  const jsonRes = taskJson({ foo: "bar" }, 201);
  assert.equal(jsonRes.status, 201);
  assert.equal(jsonRes.headers.get("Cache-Control"), "no-store");

  const valRes = validationFailure({ field: ["lỗi"] });
  assert.equal(valRes.status, 400);

  const fail401 = taskFailureResponse(
    new TaskApiError(401, "UNAUTHENTICATED", "Chưa đăng nhập"),
  );
  assert.equal(fail401.status, 401);

  const fail500 = taskFailureResponse(new Error("unexpected crash"));
  assert.equal(fail500.status, 500);
});

test("route-helpers: readJsonObject phân tích JSON an toàn", async () => {
  const validReq = new Request("http://localhost", {
    method: "POST",
    body: JSON.stringify({ key: "val" }),
  });
  const valid = await readJsonObject(validReq);
  assert.deepEqual(valid, { key: "val" });

  const arrayReq = new Request("http://localhost", {
    method: "POST",
    body: JSON.stringify([1, 2, 3]),
  });
  const array = await readJsonObject(arrayReq);
  assert.equal(array, null);

  const textReq = new Request("http://localhost", {
    method: "POST",
    body: "not json",
  });
  const text = await readJsonObject(textReq);
  assert.equal(text, null);
});

test("client: các hàm gọi proxy Next.js đúng đường dẫn, method và payload", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; method?: string; body?: string }[] = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({
      url,
      method: init?.method,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    return new Response(JSON.stringify({ id: VALID_UUID, title: "Test" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await listTasks({ status: "TO_DO", page: 1 });
    assert.equal(calls[0].url, "/api/tasks?page=1&status=TO_DO");

    await getTask(VALID_UUID);
    assert.equal(calls[1].url, `/api/tasks/${VALID_UUID}`);

    await createTask({
      teamId: VALID_UUID,
      title: "Task mới",
      accountableUserId: VALID_UUID,
      priority: "MEDIUM",
      deadlineAt: VALID_DATE,
      deadlineType: "FLEXIBLE",
      requiredPeople: 1,
      assignmentMode: "DIRECT",
    });
    assert.equal(calls[2].url, "/api/tasks");
    assert.equal(calls[2].method, "POST");
    assert(calls[2].body?.includes("Task mới"));

    await updateTask(VALID_UUID, { expectedVersion: 1, title: "Đã sửa" });
    assert.equal(calls[3].url, `/api/tasks/${VALID_UUID}`);
    assert.equal(calls[3].method, "PATCH");
    assert(calls[3].body?.includes("Đã sửa"));

    await updateTaskRequiredPeople(VALID_UUID, {
      expectedVersion: 2,
      requiredPeople: 5,
    });
    assert.equal(calls[4].url, `/api/tasks/${VALID_UUID}/required-people`);
    assert.equal(calls[4].method, "PATCH");
    assert(calls[4].body?.includes('"requiredPeople":5'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("backend: taskBackendRequest xử lý baseUrl, kết nối và lỗi contract từ backend", async () => {
  const originalEnv = process.env.CWRM_API_BASE_URL;
  const originalFetch = globalThis.fetch;

  try {
    // 1. Khi chưa cấu hình CWRM_API_BASE_URL
    delete process.env.CWRM_API_BASE_URL;
    await assert.rejects(
      async () => taskBackendRequest("/tasks", { token: "dummy" }),
      (err: unknown) => {
        assert(err instanceof TaskApiError);
        assert.equal(err.status, 503);
        assert.equal(err.code, "API_NOT_CONFIGURED");
        return true;
      },
    );

    // Cấu hình URL hợp lệ
    process.env.CWRM_API_BASE_URL = "http://backend.internal:3001";

    // 2. Khi fetch bị lỗi mạng
    globalThis.fetch = (async () => {
      throw new Error("Network connection refused");
    }) as typeof fetch;

    await assert.rejects(
      async () => taskBackendRequest("/tasks", { token: "dummy" }),
      (err: unknown) => {
        assert(err instanceof TaskApiError);
        assert.equal(err.status, 503);
        assert.equal(err.code, "API_UNAVAILABLE");
        return true;
      },
    );

    // 3. Khi backend trả 422 FILTER_NOT_AVAILABLE
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: "FILTER_NOT_AVAILABLE",
            message: "Bộ lọc này chưa được hỗ trợ vì module nguồn chưa triển khai.",
            details: { unsupportedFilters: ["riskLevel"] },
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () =>
        taskBackendRequest("/tasks?riskLevel=HIGH", { token: "dummy" }),
      (err: unknown) => {
        assert(err instanceof TaskApiError);
        assert.equal(err.status, 422);
        assert.equal(err.code, "FILTER_NOT_AVAILABLE");
        assert.deepEqual(err.details.unsupportedFilters, ["riskLevel"]);
        return true;
      },
    );

    // 4. Khi backend trả 200 thành công
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      assert.equal(url, "http://backend.internal:3001/tasks");
      return new Response(JSON.stringify({ total: 1, items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const res = await taskBackendRequest<{ total: number; items: unknown[] }>(
      "/tasks",
      { token: "dummy" },
    );
    assert.equal(res.total, 1);
    assert.deepEqual(res.items, []);
  } finally {
    process.env.CWRM_API_BASE_URL = originalEnv;
    globalThis.fetch = originalFetch;
  }
});

test("422 FILTER_NOT_AVAILABLE: phân tích lỗi và chuyển tên bộ lọc sang tiếng Việt", () => {
  const err = new TaskApiError(
    422,
    "FILTER_NOT_AVAILABLE",
    "Bộ lọc này chưa được hỗ trợ.",
    { unsupportedFilters: ["riskLevel", "openWorkState"] },
  );
  const info = toTaskErrorInfo(err);
  assert.equal(info.status, 422);
  assert.equal(info.code, "FILTER_NOT_AVAILABLE");
  assert.deepEqual(info.unsupportedFilters, ["riskLevel", "openWorkState"]);
  assert.deepEqual(formatUnsupportedFilterNames(info.unsupportedFilters), [
    "Mức độ rủi ro",
    "Trạng thái nhận việc tự do",
  ]);
});

test("permissions: quyền tạo/sửa Task không mặc định cho phép khi thiếu dữ liệu", () => {
  // Quyền tạo task: chỉ MANAGER
  assert.equal(canCreateTask("MANAGER"), true);
  assert.equal(canCreateTask("MEMBER"), false);
  assert.equal(canCreateTask(null), false);
  assert.equal(canCreateTask(undefined), false);

  // Quyền sửa task: phải có EDIT_TASK trong availableActions
  assert.equal(canEditTask({ availableActions: ["EDIT_TASK"] }), true);
  assert.equal(canEditTask({ availableActions: ["START"] }), false);
  assert.equal(canEditTask({ availableActions: [] }), false);
  assert.equal(canEditTask(null), false);
  assert.equal(
    canEditTask({} as unknown as { availableActions: never[] }),
    false,
  );

  // Quyền đổi số người cần: phải có UPDATE_REQUIRED_PEOPLE
  assert.equal(
    canUpdateRequiredPeople({ availableActions: ["UPDATE_REQUIRED_PEOPLE"] }),
    true,
  );
  assert.equal(canUpdateRequiredPeople({ availableActions: ["EDIT_TASK"] }), false);
  assert.equal(canUpdateRequiredPeople(undefined), false);
});
