import assert from "node:assert/strict";
import test from "node:test";
import { toTaskErrorInfo } from "./errors";
import { TaskApiError } from "@/lib/task/errors";
test("Milestone errors attach team mismatch to selector", () => {
  const info = toTaskErrorInfo(new TaskApiError(422,"MILESTONE_TEAM_MISMATCH","Không đúng Team",{milestoneId:"id"}));
  assert.ok(info.fields.milestoneId[0].includes("cùng Team"));
});
test("Milestone errors attach completed state to selector without relabelling unrelated failures", () => {
  assert.ok(toTaskErrorInfo(new TaskApiError(422,"INVALID_STATE_TRANSITION","Không hợp lệ",{milestoneStatus:"COMPLETED"})).fields.milestoneId);
  assert.equal(toTaskErrorInfo(new TaskApiError(422,"INVALID_STATE_TRANSITION","Không hợp lệ",{})).fields.milestoneId,undefined);
});
