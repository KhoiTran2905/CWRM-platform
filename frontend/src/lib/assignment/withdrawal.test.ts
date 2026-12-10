import assert from "node:assert/strict";
import test from "node:test";
import { withdrawalPayload, validateWithdrawal } from "./withdrawal";
import { openWorkHref, openWorkQuery } from "./open-work-query";
const user = "33333333-3333-4333-8333-333333333333";
test("withdrawal: request trims reason, keeps assignment version", () => {
  assert.deepEqual(
    withdrawalPayload("request", {
      reason: "  Có việc cá nhân  ",
      expectedVersion: 7,
    }),
    { reason: "Có việc cá nhân", expectedVersion: 7 },
  );
});
test("withdrawal: missing/blank reasons, unknown keys and invalid versions fail", () => {
  for (const b of [
    { expectedVersion: 1 },
    { expectedVersion: 1, reason: " " },
    { expectedVersion: 0, reason: "a" },
    { expectedVersion: 1.2, reason: "a" },
    { expectedVersion: 1, reason: "a", status: "APPROVED" },
  ])
    assert.throws(() => withdrawalPayload("request", b));
});
test("withdrawal: cancel uses request version only; approval reason optional, rejection required", () => {
  assert.deepEqual(withdrawalPayload("cancel", { expectedVersion: 3 }), {
    expectedVersion: 3,
  });
  assert.throws(() =>
    withdrawalPayload("cancel", { expectedVersion: 3, reason: "x" }),
  );
  assert.deepEqual(withdrawalPayload("approve", { expectedVersion: 4 }), {
    expectedVersion: 4,
  });
  assert.throws(() => withdrawalPayload("reject", { expectedVersion: 4 }));
  assert.deepEqual(
    withdrawalPayload("reject", {
      expectedVersion: 4,
      decisionReason: " Cần bàn giao ",
    }),
    { expectedVersion: 4, decisionReason: "Cần bàn giao" },
  );
});
test("replacement: omission inherits role, null clears role; explicit role and user must be UUID", () => {
  const b = { expectedVersion: 2, reason: "Bàn giao", replacementUserId: user };
  assert.ok(!Object.hasOwn(withdrawalPayload("replacement", b), "taskRoleId"));
  assert.equal(
    withdrawalPayload("replacement", { ...b, taskRoleId: null }).taskRoleId,
    null,
  );
  assert.equal(
    withdrawalPayload("replacement", { ...b, taskRoleId: user }).taskRoleId,
    user,
  );
  assert.throws(() =>
    withdrawalPayload("replacement", { ...b, taskRoleId: "" }),
  );
  assert.throws(() =>
    withdrawalPayload("replacement", { ...b, replacementUserId: "x" }),
  );
});
test("withdrawal: Unicode reasons enforce 10000 code points after trim", () => {
  assert.equal(
    (
      withdrawalPayload("request", {
        expectedVersion: 1,
        reason: "😀".repeat(10000),
      }).reason as string
    ).length,
    20000,
  );
  assert.throws(() =>
    withdrawalPayload("request", {
      expectedVersion: 1,
      reason: "😀".repeat(10001),
    }),
  );
});
test("Open Work: only supported states reach server; pager preserves state", () => {
  assert.deepEqual(openWorkQuery({ page: "2", state: "TEMPORARILY_FULL" }), {
    page: 2,
    state: "TEMPORARILY_FULL",
  });
  assert.equal(
    openWorkHref(3, "TEMPORARILY_FULL"),
    "/open-work?page=3&state=TEMPORARILY_FULL",
  );
  assert.deepEqual(openWorkQuery({ page: "-1", state: ["OPEN", "CLOSED"] }), {
    page: 1,
    state: undefined,
  });
  assert.deepEqual(openWorkQuery({ page: "1.5", state: "unexpected" }), {
    page: 1,
    state: undefined,
  });
});
test("withdrawal: incomplete response cannot invent request version or pending state", () => {
  const b = {
    id: user,
    assignmentId: user,
    taskId: user,
    taskTitle: "Bàn giao",
    requesterUserId: user,
    requesterDisplayName: "Thành viên",
    reason: "Lịch làm việc",
    status: "PENDING",
    version: 1,
    decisionReason: null,
    decidedAt: null,
  };
  assert.equal(validateWithdrawal(b).version, 1);
  for (const value of [
    null,
    {},
    { ...b, version: undefined },
    { ...b, status: "UNKNOWN" },
    { ...b, decisionReason: undefined },
  ])
    assert.throws(() => validateWithdrawal(value));
});

test("Pending withdrawal metadata uses request version, rejects incomplete/stale shape", async () => {
  const { pendingWithdrawalMetadata } = await import("./withdrawal");
  const value={id:user,assignmentId:user,version:8};
  assert.deepEqual(pendingWithdrawalMetadata(value),value);
  for (const b of [{...value,version:0},{...value,version:undefined},{...value,id:"bad"}]) assert.throws(()=>pendingWithdrawalMetadata(b));
});
test("No pending withdrawal clears metadata instead of retaining mutation response", async () => {
  const { pendingWithdrawalMetadata } = await import("./withdrawal");
  assert.equal(pendingWithdrawalMetadata(null),null);
});
