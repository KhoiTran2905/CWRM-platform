import assert from "node:assert/strict";
import test from "node:test";
import { executionPayload, validateBlocker, validateProgressResult, validateTaskDependency } from "./validation";
import { executionMutation } from "./client";
import { TaskApiError } from "@/lib/task/errors";

const id = "22222222-2222-4222-8222-222222222222";

test("Progress requires an integer 0..100 and a positive expectedVersion", () => {
  assert.deepEqual(executionPayload("progress", { progress: 40, expectedVersion: 2 }), { expectedVersion: 2, progress: 40 });
  assert.deepEqual(
    executionPayload("progress", { progress: 100, note: "  xong phần API  ", expectedVersion: 3 }),
    { expectedVersion: 3, progress: 100, note: "xong phần API" },
  );
  for (const body of [
    { progress: 101, expectedVersion: 1 },
    { progress: 4.5, expectedVersion: 1 },
    { progress: 40 },
    { progress: 40, expectedVersion: 0 },
    { progress: 40, expectedVersion: 1, effortActualHours: 2 },
    { progress: 40, expectedVersion: 1, note: " " },
  ])
    assert.throws(() => executionPayload("progress", body));
});

test("Manager intervention needs a reason and at least progress or actual effort", () => {
  assert.deepEqual(
    executionPayload("intervention", { reason: " Rà soát ", expectedVersion: 2, progress: 30 }),
    { expectedVersion: 2, reason: "Rà soát", progress: 30 },
  );
  assert.deepEqual(
    executionPayload("intervention", { reason: "Điều chỉnh", expectedVersion: 2, effortActualHours: 0 }),
    { expectedVersion: 2, reason: "Điều chỉnh", effortActualHours: 0 },
  );
  for (const body of [
    { reason: "x", expectedVersion: 2 },
    { reason: " ", expectedVersion: 2, progress: 10 },
    { reason: "x", expectedVersion: 2, progress: 10, effortActualHours: null },
    { reason: "x", expectedVersion: 2, effortActualHours: -1 },
  ])
    assert.throws(() => executionPayload("intervention", body));
});

test("Blocker create requires cause and impact; resolve note is optional and bounded", () => {
  assert.deepEqual(
    executionPayload("blocker", { cause: "Thiếu dữ liệu", impact: "Không thể kiểm thử" }),
    { cause: "Thiếu dữ liệu", impact: "Không thể kiểm thử" },
  );
  assert.deepEqual(executionPayload("resolve", {}), {});
  assert.deepEqual(executionPayload("resolve", { resolutionNote: " Đã xử lý " }), { resolutionNote: "Đã xử lý" });
  assert.throws(() => executionPayload("blocker", { cause: "x" }));
  assert.throws(() => executionPayload("resolve", { resolutionNote: "x".repeat(1001) }));
});

test("Comment and Work Update enforce contract lengths and safe output URLs", () => {
  assert.deepEqual(executionPayload("comment", { body: " Trao đổi " }), { body: "Trao đổi" });
  assert.deepEqual(
    executionPayload("work-update", { content: "Cập nhật", outputUrl: " https://example.com/a " }),
    { content: "Cập nhật", outputUrl: "https://example.com/a" },
  );
  for (const body of [
    { content: "x", outputUrl: "javascript:alert(1)" },
    { content: " " },
    { content: "x".repeat(10001) },
  ])
    assert.throws(() => executionPayload("work-update", body));
  assert.throws(() => executionPayload("comment", { body: "" }));
  assert.throws(() => executionPayload("comment", { body: "x".repeat(5001) }));
});

test("Dependency needs a UUID predecessor and version; remove needs a reason", () => {
  assert.deepEqual(
    executionPayload("dependency", { predecessorTaskId: id, expectedVersion: 1 }),
    { expectedVersion: 1, predecessorTaskId: id },
  );
  assert.deepEqual(executionPayload("dependency-remove", { reason: " Đổi kế hoạch " }), { reason: "Đổi kế hoạch" });
  assert.throws(() => executionPayload("dependency", { predecessorTaskId: "other", expectedVersion: 1 }));
  assert.throws(() => executionPayload("dependency-remove", { reason: " " }));
});

test("Block/unblock require a reason and use Task version", () => {
  assert.deepEqual(
    executionPayload("block", { reason: "Chờ dữ liệu", expectedVersion: 4 }),
    { expectedVersion: 4, reason: "Chờ dữ liệu" },
  );
  assert.throws(() => executionPayload("unblock", { expectedVersion: 4 }));
  assert.deepEqual(
    executionPayload("unblock", { expectedVersion: 4, reason: "  Đã đủ  " }),
    { expectedVersion: 4, reason: "Đã đủ" },
  );
  assert.throws(() => executionPayload("block", { expectedVersion: 4 }));
});

test("Effort allocation and remaining effort accept 0/null with version", () => {
  assert.deepEqual(
    executionPayload("effort", { estimateHours: 0, expectedVersion: 1 }),
    { expectedVersion: 1, estimateHours: 0 },
  );
  assert.deepEqual(
    executionPayload("effort", { estimateHours: null, expectedVersion: 1 }),
    { expectedVersion: 1, estimateHours: null },
  );
  assert.deepEqual(
    executionPayload("remaining", { remainingEffortHours: null, expectedVersion: 2, reason: " Chưa khai " }),
    { expectedVersion: 2, remainingEffortHours: null, reason: "Chưa khai" },
  );
  for (const body of [
    { estimateHours: -1, expectedVersion: 1 },
    { estimateHours: 1 },
  ])
    assert.throws(() => executionPayload("effort", body));
  assert.throws(() => executionPayload("remaining", { remainingEffortHours: -0.5, expectedVersion: 1 }));
});

test("Response guards reject broken entities instead of presenting them as success", () => {
  assert.deepEqual(
    validateProgressResult({ update: null, task: { id, version: 3 } }),
    { update: null, task: { id, version: 3 } },
  );
  assert.throws(() => validateProgressResult({ update: { id }, task: { id, version: 1 } }));
  assert.throws(() =>
    validateBlocker({ id, taskId: id, assignmentId: id, reportedByUserId: id, cause: "a", impact: "b", status: "OTHER", openedAt: new Date().toISOString() }),
  );
  assert.deepEqual(
    validateTaskDependency({ id, predecessorTaskId: id, successorTaskId: id, dependencyType: "FINISH_TO_START" }),
    { id, predecessorTaskId: id, successorTaskId: id, dependencyType: "FINISH_TO_START" },
  );
  assert.throws(() =>
    validateTaskDependency({ id, predecessorTaskId: id, successorTaskId: id, dependencyType: "START_TO_FINISH" }),
  );
});

test("Unblock rejects missing, blank, null, non-string reason and invalid Task version", () => {
  const invalid = (error: unknown) => error instanceof TaskApiError && error.status === 400 && error.code === "VALIDATION_ERROR";
  for (const reason of [undefined, "", " ", "\t\n\u00a0\u3000", null, 42]) {
    assert.throws(() => executionPayload("unblock", { expectedVersion: 4, reason }), invalid);
  }
  for (const expectedVersion of [undefined, 0, -1, 1.5, "4"]) {
    assert.throws(() => executionPayload("unblock", { expectedVersion, reason: "Đã xử lý" }), invalid);
  }
});

test("Unblock reason is limited to 10000 Unicode code points after trimming", () => {
  const reason = "😀".repeat(10000);
  assert.deepEqual(executionPayload("unblock", { expectedVersion: 4, reason: `  ${reason}\n` }), { expectedVersion: 4, reason });
  assert.throws(() => executionPayload("unblock", { expectedVersion: 4, reason: reason + "a" }));
});

test("Unblock client rejects invalid reason before any network request", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error("Unexpected network request"); };
  try {
    for (const body of [{ expectedVersion: 4 }, { expectedVersion: 4, reason: " \t " }, { expectedVersion: 4, reason: null }]) {
      await assert.rejects(executionMutation("unblock", id, body), (error: unknown) => error instanceof TaskApiError && error.status === 400);
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Unblock client sends trimmed reason and the provided Task version once", async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{url: string; method: string | undefined; body: unknown}> = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: JSON.parse(String(init?.body)) });
    return Response.json({ id, version: 5, status: "IN_PROGRESS" });
  };
  try {
    await executionMutation("unblock", id, { expectedVersion: 4, reason: "  Đã có dữ liệu mới  " });
    assert.deepEqual(calls, [{ url: `/api/execution/unblock/${id}`, method: "POST", body: { expectedVersion: 4, reason: "Đã có dữ liệu mới" } }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
